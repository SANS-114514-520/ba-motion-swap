// A bounded framebuffer on high-DPI screens also keeps the browser from
// allocating huge depth and multisample buffers during resize / rotation.
export function displayRatio(w, h, dpr, mobile, lite, software = false) {
  const area = Math.max(1,w) * Math.max(1,h);
  const pixels = software ? 360000 : lite ? 920000 : mobile ? 1450000 : 2800000;
  const limit = software ? 1 : lite ? 1 : mobile ? 1.5 : 2;
  return Math.min(dpr || 1, limit, Math.sqrt(pixels / area), (software ? 960 : 4096) / Math.max(1,w,h));
}

// Probe the same canvas we will use. A failed high-quality request must not
// leave the viewer without a catalog, controls or an animation loop.
export function openWebGL(canvas, THREE, antialias, lite) {
  for (const aa of antialias ? [true, false] : [false]) {
    let gl;
    try {
      const options = { antialias:aa, alpha:false, depth:true, stencil:false,
        preserveDrawingBuffer:false, powerPreference:'default' };
      gl = canvas.getContext('webgl2', options);
      if (!gl || gl.isContextLost()) continue;
      const r = new THREE.WebGLRenderer({canvas,context:gl,...options});
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.shadowMap.enabled = true;
      r.shadowMap.type = lite ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      return r;
    } catch (e) {
      console.warn('[display] WebGL initialization failed',e);
      if (gl) break; // a context already exists on this canvas
    }
  }
  return null;
}

// Software preview for disabled or lost WebGL. Work directly from Three's
// deformed vertices, with a depth buffer, perspective correct UVs and alpha
// cutouts. The normal renderer and OrbitControls retain their own canvas.
export function makeSoftwarePreview(canvas, THREE) {
  const ctx = canvas.getContext('2d', {alpha:false});
  if (!ctx) throw new Error('浏览器不支持画布，请在系统浏览器中打开。');
  const textures = new WeakMap(), matrix = new THREE.Matrix4();
  const vertex = new THREE.Vector3(), pt = new THREE.Vector4(), color = new THREE.Color();
  const stats = {calls:0,triangles:0};
  let ratio=1, image, depth, w=0, h=0;
  let projected = new Float32Array(0), seen = new Uint32Array(0), serial=0;
  function sampleMap(map) {
    const img=map?.image;
    if (!img?.width || !img.height) return null;
    if (textures.has(img)) return textures.get(img);
    let data=null;
    try {
      if (img.data instanceof Uint8Array && img.data.length === img.width*img.height*4) data=img;
      else {
        const tmp=canvas.ownerDocument.createElement('canvas'), k=Math.min(1,1024/Math.max(img.width,img.height));
        tmp.width=Math.max(1,Math.round(k*img.width)); tmp.height=Math.max(1,Math.round(k*img.height));
        const c=tmp.getContext('2d',{willReadFrequently:true});
        c.drawImage(img,0,0,tmp.width,tmp.height);
        data=c.getImageData(0,0,tmp.width,tmp.height);
        tmp.width=tmp.height=1;
      }
    } catch { /* A non-readable image can still use the material color. */ }
    textures.set(img,data);
    return data;
  }
  function mesh(o) {
    if (!o.isMesh || o.userData.isOutline || !o.visible) return;
    const m=o.userData.origMat ?? o.material;
    if (!m || !m.visible || m.isShadowMaterial || m.isShaderMaterial || m.opacity===0) return;
    const g=o.geometry, pos=g.attributes.position, uv=g.attributes.uv;
    if (!pos || Array.isArray(m)) return;
    const map=uv && m.map, tex=sampleMap(map);
    const threshold=255*Math.max(m.alphaTest || 0,m.transparent ? .32 : 0);
    if (pos.count>seen.length) {
      seen=new Uint32Array(pos.count);
      projected=new Float32Array(pos.count*6);
    }
    ++serial;
    const p=projected;
    const col=color.copy(m.color ?? white).convertLinearToSRGB();
    const red=col.r,green=col.g,blue=col.b;
    const ids=g.index?.array, start=g.drawRange.start, end=Math.min(start+g.drawRange.count,ids?.length ?? pos.count);
    if (map?.matrixAutoUpdate) map.updateMatrix();
    const uvMat=map?.matrix?.elements;
    function project(i) {
      const k=i*6;
      if (seen[i]===serial) return k;
      seen[i]=serial;
      o.getVertexPosition(i,vertex);
      pt.set(vertex.x,vertex.y,vertex.z,1).applyMatrix4(matrix);
      const inv=pt.w>1e-6 ? 1/pt.w : 0;
      p[k]=(1+pt.x*inv)*w*.5; p[k+1]=(1-pt.y*inv)*h*.5;
      p[k+2]=pt.z*inv; p[k+3]=inv;
      if (tex) {
        const x=uv.getX(i),y=uv.getY(i);
        const u=uvMat ? uvMat[0]*x+uvMat[3]*y+uvMat[6] : x;
        const v=uvMat ? uvMat[1]*x+uvMat[4]*y+uvMat[7] : y;
        p[k+4]=u*inv; p[k+5]=(map.flipY ? 1-v : v)*inv;
      }
      return k;
    }
    const rgba=image.data;
    stats.calls++;
    for (let i=start; i+2<end; i+=3) {
      const a=project(ids ? ids[i] : i), b=project(ids ? ids[i+1] : i+1), c=project(ids ? ids[i+2] : i+2);
      if (!p[a+3] || !p[b+3] || !p[c+3]) continue;
      const x0=p[a], y0=p[a+1], x1=p[b], y1=p[b+1], x2=p[c], y2=p[c+1];
      const area=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0);
      if (!(Math.abs(area)>.005)) continue;
      const left=Math.max(0,Math.floor(Math.min(x0,x1,x2))),right=Math.min(w-1,Math.ceil(Math.max(x0,x1,x2)));
      const top=Math.max(0,Math.floor(Math.min(y0,y1,y2))),bottom=Math.min(h-1,Math.ceil(Math.max(y0,y1,y2)));
      const du=(y2-y0)/area,dv=(y0-y1)/area;
      stats.triangles++;
      for(let y=top;y<=bottom;y++) {
        let u=(left+.5-x0)*du-(y+.5-y0)*(x2-x0)/area;
        let v=(left+.5-x0)*dv+(y+.5-y0)*(x1-x0)/area;
        for(let x=left;x<=right;x++,u+=du,v+=dv) {
          const s=1-u-v;
          if (s < -1e-6 || u < -1e-6 || v < -1e-6) continue;
          const id=y*w+x, z=s*p[a+2]+u*p[b+2]+v*p[c+2]-(o.renderOrder>0 ? 1e-5 : 0);
          if (z>depth[id] || z < -1 || z>1) continue;
          let r=255,gc=255,bl=255;
          if (tex) {
            const d=1/(s*p[a+3]+u*p[b+3]+v*p[c+3]);
            let tx=(s*p[a+4]+u*p[b+4]+v*p[c+4])*d,ty=(s*p[a+5]+u*p[b+5]+v*p[c+5])*d;
            tx=map.wrapS===THREE.RepeatWrapping ? tx-Math.floor(tx) : Math.max(0,Math.min(.999999,tx));
            ty=map.wrapT===THREE.RepeatWrapping ? ty-Math.floor(ty) : Math.max(0,Math.min(.999999,ty));
            const offset=4*(Math.floor(tx*tex.width)+tex.width*Math.floor(ty*tex.height));
            if (tex.data[offset+3]<threshold) continue;
            r=tex.data[offset]; gc=tex.data[offset+1]; bl=tex.data[offset+2];
          }
          depth[id]=z;
          rgba[id*4]=r*red; rgba[id*4+1]=gc*green; rgba[id*4+2]=bl*blue;
        }
      }
    }
  }
  const white=new THREE.Color(0xffffff), vp=new THREE.Matrix4();
  return {
    software:true, info:{render:stats}, capabilities:{maxTextureSize:1024},
    getPixelRatio:()=>ratio, setPixelRatio:k=>{ratio=k;},
    setSize(width,height) {
      w=Math.max(1,Math.floor(width*ratio)); h=Math.max(1,Math.floor(height*ratio));
      if (w===canvas.width && h===canvas.height && image) return;
      canvas.width=w; canvas.height=h;
      image=ctx.createImageData(w,h); depth=new Float32Array(w*h);
    },
    render(scene,camera) {
      if (!image) return;
      const bg=scene.background?.isColor ? scene.background.getHex() : 0xe1eaf5;
      const pixels=image.data;
      for (let i=0;i<pixels.length;i+=4) {
        pixels[i]=bg>>16;pixels[i+1]=(bg>>8)&255;pixels[i+2]=bg&255;pixels[i+3]=255;
      }
      depth.fill(Infinity);
      stats.calls=stats.triangles=0;
      scene.updateMatrixWorld();camera.updateMatrixWorld();
      vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      scene.traverseVisible(o=>{
        if (!o.isMesh || !o.layers.test(camera.layers) || o.userData.isOutline) return;
        matrix.multiplyMatrices(vp,o.matrixWorld);
        mesh(o);
      });
      ctx.putImageData(image,0,0);
    }
  };
}
