// Hand-keyed from the supplied clip. Screen left is the performer's right.
// Keep the choreography independent of any one student's bind pose.
import * as T from "./vendor/three.module.min.js";

export const DANCE_NAME = "二创舞蹈·其一";
const END = 29.75;

export function danceStudent(m) {
  return !!m && !m.localFile && !m.npc && !m.boss && (m.student === true || Number.isInteger(m.icon))
    && !/\b(?:Boss|Raid|Mob|NPC)\b/i.test(m.name);
}

// The same motion source can survive a model change. Recheck both sides,
// including the two students who have text identifiers in the catalog.
export function syncDance(p, shown, source) {
  const i = p.dance ? p.clips.indexOf(p.dance) : -1;
  if (danceStudent(shown) && (!source || danceStudent(source))) {
    if (i < 0) {
      p.dance ??= new T.AnimationClip(DANCE_NAME, END, []);
      p.clips.splice(1, 0, p.dance);
    }
  } else if (i >= 0) {
    p.mixer.uncacheClip(p.dance);
    p.clips.splice(i, 1);
  }
}

// Upper arm, forearm: outward / up / forward in the chest frame, plus
// wrist bend. Use an intermediate forward direction when crossing the body.
const arms = {
  hip:   [ .75,-1,-.14, -.85,-.78,.58,  5],
  low:   [ .36,-1,-.15, .16,-1,.14,   0],
  swing: [ .68,-1,.06, .69,-1,.29, -10],
  down:  [ .10,-1,.28, -.35,-1,.74, -10],
  open:  [ 1,.01,.09, 1,.06,.22,    5],
  high:  [ 1,.27,.12, .85,.53,.16,  9],
  bend:  [ 1,-.19,.15, .57,.74,.42, 10],
  wave:  [ .82,-.35,.36, .04,1,.61, 15],
  ear:   [ .74,-.52,.52, -.36,1,.60,  8],
  face:  [ .18,-.35,.95, -.17,.94,.58, -5],
  brow:  [ .14,.12,.92, -.47,1,.57,  8],
  chest: [ .46,-.80,.64, -.94,.31,.62, 0],
  fold:  [ .27,-.34,.96, -1,.05,.48,  0],
  cross: [-.28,-.18,1, -1,.16,.52,   8],
  elbow: [ 1,.04,.45, -.8,-.65,.63,  4],
  push:  [ .15,-.12,1, -.12,.21,1,   7],
  reach: [ .12,.40,1, -.13,.65,1,    4],
  offer: [ .41,-.90,.48, .31,.19,1, -16],
  clap:  [ .22,-.84,.68, -.82,.48,.81, 2],
  palm:  [ .29,-.81,.58, .04,.76,.84, 10],
  spread:[ .48,-.70,.57, .44,.73,.70, 18],
  out:   [ .77,-.38,.54, 1,.25,.46,  -9],
};

// seconds, continuous yaw, torso pitch/roll, head pitch/roll, gaze offset,
// arm on the left and right of the initial view.
const top = [
  [0,-32,-3,2,0,-4,23,'hip','hip'], [.66,-32,-3,2,0,-4,23,'hip','hip'],
  [1,0,2,3,0,5,0,'low','low'], [1.25,0,8,-6,17,-10,0,'swing','swing'],
  [1.50,14,0,-7,9,-14,-5,'fold','out'], [1.75,4,5,-9,21,-19,-4,'ear','ear'],
  [2,0,-3,6,3,1,0,'ear','ear'], [2.25,0,2,7,14,14,0,'ear','ear'],
  [2.5,9,5,0,19,6,1,'face','ear'], [2.75,32,-3,-9,5,-9,-25,'cross','face'],
  [3,40,-5,-8,8,-10,-26,'cross','fold'], [3.25,33,-4,-6,3,-4,-22,'fold','face'],
  [3.5,18,0,-8,12,-12,-10,'cross','hip'], [3.75,5,4,3,8,-3,-3,'cross','hip'],
  [4,0,2,7,9,7,0,'elbow','cross'], [4.25,-36,-3,4,8,8,19,'hip','cross'],
  [4.5,-4,7,-4,18,-8,4,'down','down'], [4.75,0,-5,0,-2,0,0,'bend','bend'],
  [5,0,1,1,0,0,0,'low','low'], [5.25,8,-4,-9,0,-2,-5,'low','low'],
  [5.5,1,1,2,2,1,-2,'low','low'], [5.75,-7,-3,8,-2,15,3,'low','low'],
  [6,-7,-4,-10,1,8,3,'low','low'], [6.25,0,3,4,0,2,0,'low','low'],
  [6.5,0,0,-6,3,-8,0,'elbow','elbow'], [6.75,0,-2,-5,1,-5,0,'face','face'],
  [7,0,3,-6,7,-12,0,'clap','clap'], [7.25,0,1,9,5,9,0,'clap','clap'],
  [7.5,0,3,-7,9,-6,0,'clap','clap'], [7.75,0,-4,2,2,1,0,'hip','hip'],
  [8,-4,-6,-9,-2,-11,0,'swing','ear'], [8.25,1,2,4,7,7,0,'low','cross'],
  [8.5,0,3,0,3,0,0,'fold','fold'], [8.75,0,-2,1,-1,0,0,'wave','open'],
  [9,0,-5,7,1,16,0,'wave','high'], [9.25,0,-2,1,8,6,0,'bend','high'],
  [9.5,0,1,0,12,2,0,'bend','high'], [9.75,0,-2,-2,7,-6,0,'wave','high'],
  [10,-6,1,2,4,4,2,'face','out'], [10.25,0,4,0,9,3,0,'clap','clap'],
  [10.5,-28,6,6,13,7,15,'push','cross'], [10.75,-10,6,-5,23,-10,6,'ear','ear'],
  [11,21,2,-7,15,-15,-15,'ear','offer'], [11.25,21,0,-9,2,-6,-14,'ear','chest'],
  [11.5,0,6,0,12,2,0,'palm','palm'], [11.75,-22,-3,7,3,8,11,'low','elbow'],
  [12,-18,0,6,7,10,14,'down','elbow'], [12.25,0,-4,-5,-2,-10,0,'open','open'],
  [12.5,4,0,-6,3,-9,0,'wave','face'], [12.75,-27,4,9,12,14,18,'down','cross'],
  [13,-26,3,8,6,16,15,'out','face'], [13.25,-12,0,4,5,3,6,'face','cross'],
  [13.5,8,2,-6,7,-9,-7,'push','hip'], [13.75,0,2,1,5,2,0,'low','low'],
  [14,57,-8,-6,-4,-12,-22,'brow','swing'], [14.25,66,-10,-4,1,-6,-27,'face','hip'],
  [14.5,62,-9,-8,-4,-10,-18,'brow','hip'], [14.75,36,-7,-8,-7,-12,-20,'ear','hip'],
  [15,0,8,4,17,12,-2,'hip','hip'], [15.25,0,-2,0,0,0,0,'down','offer'],
  [15.5,0,-3,3,-4,8,0,'palm','chest'], [15.75,0,-1,1,3,2,0,'face','hip'],
  [16,0,2,-10,1,-19,0,'chest','palm'], [16.25,0,-5,0,-6,-4,0,'spread','hip'],
  [16.5,0,0,4,1,3,0,'hip','spread'], [16.75,0,-2,-4,-3,-5,0,'chest','chest'],
  [17,0,1,0,4,0,0,'offer','offer'], [17.25,0,-2,0,2,0,0,'out','out'],
  [17.5,0,-5,-2,-6,-6,0,'palm','palm'], [17.75,-36,-6,7,-3,3,18,'hip','hip'],
  [18,-49,-10,4,-9,7,13,'reach','reach'], [18.25,-38,-6,1,6,1,25,'hip','hip'],
  [18.5,-46,-7,-3,-3,-5,23,'reach','push'], [18.75,-38,-6,4,1,4,25,'hip','hip'],
  [19,-12,3,4,4,9,7,'cross','cross'], [19.25,18,-4,-8,-4,-5,-12,'out','open'],
  [19.5,135,3,0,5,1,22,'fold','fold'], [19.65,206,1,0,2,0,15,'down','down'],
  [19.78,270,2,3,1,5,8,'swing','swing'], [20,368,-1,7,3,8,12,'low','low'],
  [20.25,395,-6,0,1,-4,-18,'low','hip'],
  [20.5,397,-4,2,-1,4,-22,'palm','palm'],
  [20.75,397,-4,2,3,2,-23,'palm','palm'],
  [21,396,-1,3,6,11,-29,'face','palm'], [21.25,395,-2,4,4,10,-31,'face','palm'],
  [21.5,396,-4,1,1,6,-29,'face','palm'], [21.75,397,-4,3,3,11,-30,'clap','palm'],
  [22,396,-2,2,4,7,-27,'face','offer'], [22.25,396,-2,2,2,8,-29,'face','spread'],
  [22.73,396,-3,2,0,6,-28,'face','spread'], [23,388,-4,4,2,8,-22,'brow','out'],
  [23.25,383,-10,-3,1,-7,-18,'fold','cross'], [23.5,375,-3,5,7,10,-12,'elbow','chest'],
  [23.75,386,-6,-3,-3,-3,-15,'swing','fold'], [24,375,2,4,8,12,-10,'elbow','hip'],
  [24.25,386,-3,-5,5,-9,-16,'chest','chest'], [24.5,393,-9,-3,0,-2,-19,'down','fold'],
  [24.75,397,-4,2,0,3,-20,'palm','palm'], [25,397,-3,1,2,4,-23,'palm','palm'],
  [25.27,395,-3,2,1,7,-26,'palm','palm'], [25.5,397,-4,2,0,6,-23,'palm','palm'],
  [25.75,396,-2,4,5,10,-29,'face','palm'], [26,396,-3,2,2,7,-27,'palm','palm'],
  [26.25,396,-1,4,6,12,-30,'face','palm'], [26.5,396,-2,4,5,10,-28,'clap','palm'],
  [26.75,396,-2,3,3,8,-30,'face','palm'], [27,397,-3,2,2,8,-29,'face','spread'],
  [27.35,397,-3,2,2,8,-29,'face','spread'], [27.5,397,-4,3,1,6,-31,'face','palm'],
  [27.75,397,-3,2,3,10,-29,'face','spread'], [28.27,397,-3,2,2,8,-29,'face','spread'],
  [28.5,397,-3,3,4,10,-31,'face','spread'], [28.75,385,6,0,17,4,-17,'face','spread'],
  [29,365,2,-3,7,-3,0,'hip','low'], [29.25,347,-3,3,2,4,11,'low','hip'],
  [29.5,328,-3,2,0,-4,23,'hip','hip'], [END,328,-3,2,0,-4,23,'hip','hip'],
].map(([time,...v]) => [time, ...v.slice(0,6), ...arms[v[6]], ...arms[v[7]]]);

// Hip sway, knee dip, then (horizontal placement, lift, depth) for each
// ankle. In cm on a reference rig of 64 cm ankle-to-head height.
const steps = [
  [0,0,1,-3,0,6,5,0,-5], [.66,0,1,-3,0,6,5,0,-5],
  [.85,-2,4,-10,1,2,9,4,0], [1,0,1,-15,0,0,15,0,0],
  [1.26,3,4,-6,2,3,12,0,0], [1.5,4,2,-5,0,0,18,3,8],
  [1.75,3,4,-5,0,0,12,0,0], [2,-2,1,-17,2,6,10,0,0],
  [2.25,-4,4,-12,0,0,6,1,1], [2.5,1,2,-9,0,0,15,1,3],
  [2.75,6,4,0,4,-3,14,0,0], [3,7,1,4,0,5,11,0,-6],
  [3.25,8,2,4,0,5,17,3,1], [3.5,4,3,-6,3,-2,14,0,0],
  [3.75,1,2,-7,0,0,10,0,0], [4,-2,3,-11,0,1,10,0,0],
  [4.25,-5,4,-13,0,0,1,3,1], [4.5,-3,5,-12,0,0,12,0,0],
  [4.75,0,2,-17,0,0,17,0,0], [5,0,1,-17,0,0,17,0,0],
  [5.25,-4,3,-17,0,0,9,6,-4], [5.5,-2,1,-12,0,0,9,0,0],
  [5.75,3,3,-10,0,0,12,4,-7], [6,-2,2,-16,0,0,12,0,0],
  [6.25,3,4,-8,3,0,12,0,0], [6.5,-4,2,-9,0,0,13,6,-5],
  [6.75,2,1,-9,0,0,13,0,0], [7,-4,4,-9,0,0,14,0,0],
  [7.25,3,2,-14,0,0,14,0,0], [7.5,-3,4,-7,2,0,14,0,0],
  [7.75,2,1,-13,0,0,10,1,0], [8,5,1,-13,18,6,10,0,0],
  [8.25,0,4,-7,0,0,7,0,0], [8.5,0,2,-7,0,0,7,0,0],
  [8.75,0,1,-7,0,0,7,0,0], [9,0,2,-7,0,0,7,0,0],
  [9.25,0,1,-7,0,0,7,0,0], [9.5,0,2,-7,0,0,7,0,0],
  [10,0,1,-7,0,0,7,0,0], [10.25,0,6,-7,0,0,7,0,0],
  [10.5,-3,3,-10,0,0,16,2,-2], [10.75,-5,5,-10,0,0,14,0,0],
  [11,1,2,-16,0,0,14,0,0], [11.25,5,4,-14,6,0,14,0,0],
  [11.5,1,5,-8,0,0,9,0,0], [11.75,-5,2,-10,0,0,18,2,0],
  [12,-4,4,-10,0,0,18,0,0], [12.25,0,1,-14,0,0,14,0,0],
  [12.5,4,3,-15,3,4,12,0,0], [12.75,-2,5,-9,0,0,9,0,0],
  [13,-2,2,-11,3,-4,9,0,0], [13.25,3,4,-5,3,3,9,0,0],
  [13.5,3,3,-11,7,-3,9,0,0], [13.75,-1,2,-10,0,0,9,4,9],
  [14,-3,1,-13,14,-10,6,0,0], [14.25,0,2,-6,0,7,6,0,-3],
  [14.5,1,2,-6,0,7,6,0,-3], [14.75,3,5,-3,4,-8,6,0,0],
  [15,0,4,-7,0,0,7,0,0], [15.25,0,2,-7,0,0,7,0,0],
  [15.5,1,1,-7,0,0,7,0,0], [15.75,0,3,-7,0,0,7,0,0],
  [16,-1,2,-7,0,0,7,0,0], [16.25,0,1,-7,0,0,7,0,0],
  [16.5,1,2,-7,0,0,7,0,0], [17,0,3,-7,0,0,7,0,0],
  [17.5,0,1,-7,0,0,7,0,0], [17.75,-3,4,-7,0,0,2,4,8],
  [18,-2,1,-5,0,-6,1,0,8], [18.25,-3,3,-5,0,-6,4,4,8],
  [18.5,-1,1,-5,0,-6,2,0,8], [18.75,1,3,-4,1,-4,4,0,6],
  [19,3,5,-8,5,-5,7,0,0], [19.25,1,2,-17,0,0,7,0,0],
  [19.50,2,2,-8,1,1,7,4,-3], [19.78,0,1,-7,0,0,6,3,1],
  [20,0,4,-9,0,0,9,0,0], [20.25,0,1,-7,0,0,7,0,0],
  [20.5,0,2,-7,0,0,7,0,0], [21,1,1,-7,0,0,7,0,0],
  [21.5,0,2,-7,0,0,7,0,0], [22,1,1,-7,0,0,7,0,0],
  [22.75,0,2,-7,0,0,7,0,0], [23,0,1,-7,0,0,7,0,0],
  [23.25,2,5,-7,0,0,10,3,4], [23.5,-2,4,-11,0,0,10,0,0],
  [23.75,3,2,-11,0,0,10,0,0], [24,-3,4,-11,0,0,10,0,0],
  [24.25,3,3,-9,3,0,10,0,0], [24.5,1,2,-7,0,0,7,0,0],
  [25,0,1,-7,0,0,7,0,0], [25.5,1,2,-7,0,0,7,0,0],
  [26,0,1,-7,0,0,7,0,0], [26.5,1,2,-7,0,0,7,0,0],
  [27,0,1,-7,0,0,7,0,0], [27.5,1,2,-7,0,0,7,0,0],
  [28,0,1,-7,0,0,7,0,0], [28.5,1,2,-7,0,0,7,0,0],
  [28.75,-1,5,-7,0,0,11,3,0], [29,0,2,-12,0,0,11,0,0],
  [29.25,-2,3,-12,0,0,6,2,-4], [29.5,0,1,-3,0,6,5,0,-5], [END,0,1,-3,0,6,5,0,-5],
];

// Piecewise cubic interpolation, with zero tangent at reversals so the
// planted foot does not go through the floor before the next step.
function sampler(keys) {
  let k = 0;
  const tangent = (a,b) => a*b <= 0 ? 0 : 2*a*b/(a+b);
  return time => {
    while (k+2 < keys.length && keys[k+1][0] <= time) k++;
    const a = keys[k-1], b = keys[k], c = keys[k+1], d = keys[k+2];
    const dt = c[0]-b[0], u = (time-b[0])/dt, v = 1-u;
    const values = [];
    for (let i=1; i<b.length; i++) {
      const slope = (c[i]-b[i])/dt;
      const m = a ? tangent(slope,(b[i]-a[i])/(b[0]-a[0])) : 0;
      const n = d ? tangent(slope,(d[i]-c[i])/(d[0]-c[0])) : 0;
      values.push(b[i]+(c[i]-b[i])*u*u*(1+2*v)+dt*u*v*(v*m-u*n));
    }
    return values;
  };
}

const V = (x,y,z) => new T.Vector3(x,y,z);
const Q = () => new T.Quaternion();
const rad = Math.PI/180;
const turn = (yaw, pitch=0, roll=0) =>
  Q().setFromEuler(new T.Euler(pitch*rad,yaw*rad,roll*rad,'YXZ'));
const align = (from,to) => Q().setFromUnitVectors(from.clone().normalize(),to.clone().normalize());

// Compute only on first play or when the preview tile enters the viewport.
// All geometry comes from the bind pose, even when switching mid-animation.
export function prepareDance(p, clip) {
  if (!clip || clip !== p.dance || clip.tracks.length) return;
  const {bones,rest} = p;
  const bone = key => bones.get('Bip001' + (key ? '_'+key : ''));
  const root = bone('') ?? bone('Pelvis');
  if (!rest.has(root)) return;
  const at = b => rest.get(b).wp.clone();
  const offset = (a,b) => at(b).sub(at(a));
  const worldLocal = rest.get(root).pw.clone().invert();
  const cm = p.height / 64;
  const sides = [-1,1].map(s => {
    const side = s<0 ? 'R_' : 'L_';
    const chain = names => names.map(name=>bone(side+name));
    return {s, arm:chain(['UpperArm','Forearm','Hand']), leg:chain(['Thigh','Calf','Foot'])};
  });
  const times = [], positions = [], tracks = new Map(), inverseParent = new Map();
  const upper = sampler(top), lower = sampler(steps);
  const delta = new Map();
  const rotate = (b,q) => { if (rest.has(b)) delta.set(b,q); };
  // Convert absolute deviations from bind pose to local rotations. Untracked
  // intervening joints, e.g. clavicles, inherit their nearest animated parent.
  function record(b,q) {
    let parent = b.parent;
    while (parent && !delta.has(parent)) parent = parent.parent;
    const r = rest.get(b);
    if (!tracks.has(b)) {
      tracks.set(b,[]);
      inverseParent.set(b,r.q.clone().multiply(r.wq.clone().invert()));
    }
    const local = inverseParent.get(b).clone();
    if (parent) local.multiply(delta.get(parent).clone().invert());
    local.multiply(q).multiply(r.wq).normalize();
    const buf = tracks.get(b), k = buf.length;
    if (k && local.dot(Q().fromArray(buf,k-4)) < 0)
      buf.push(-local.x,-local.y,-local.z,-local.w);
    else local.toArray(buf,k);
  }

  for (let frame=0; frame<=END*20; frame++) {
    const t = frame/20;
    times.push(t);
    delta.clear();
    const [yaw,pitch,lean,nod,tilt,gaze,...hands] = upper(t);
    const [sway,dip,...feet] = lower(t);
    const pelvis = turn(yaw,0,-lean*.22), chest = turn(yaw,pitch,lean);
    const pivot = turn(yaw);
    const origin = at(root).add(V(sway,-dip,0).multiplyScalar(cm));
    rotate(root,pelvis);
    rotate(bone('Spine'),turn(yaw,pitch*.53,lean*.55));
    rotate(bone('Spine1'),chest);
    rotate(bone('Neck'),turn(yaw+gaze*.45,(pitch+nod)/2,(lean+tilt)/2));
    rotate(bone('Head'),turn(yaw+gaze,nod,tilt));
    const legs = [];
    for (const {s,arm,leg} of sides) {
      if (arm.every(b=>rest.has(b))) {
        const [a,b,c] = arm;
        const [x,y,z,u,v,w,bend] = hands.slice(s<0?0:7);
        // Going through a forward reference avoids an unstable 180° twist
        // when the forearm folds across the chest.
        const aim = (axis,dir) => chest.clone().multiply(align(V(0,0,1),dir)).multiply(align(axis,V(0,0,1)));
        rotate(a,aim(offset(a,b),V(s*x,y,z)));
        const elbow = aim(offset(b,c),V(s*u,v,w));
        rotate(b,elbow);
        const wave = ((t>20.5 && t<23) || (t>24.75 && t<28.75)) ? Math.sin(2*Math.PI*4*t)*9 : 0;
        rotate(c,turn(0,0,s*(bend+wave)).multiply(elbow));
      }
      if (!leg.every(b=>rest.has(b))) continue;
      const [a,b,c] = leg, [x,lift,z] = feet.slice(s<0?0:3);
      const hip = offset(root,a).applyQuaternion(pelvis);
      const target = V(x*cm,0,offset(root,c).z+z*cm).applyQuaternion(pivot).add(at(root));
      target.y = at(c).y+lift*cm;
      const femur = offset(a,b), calf = offset(b,c);
      const length = femur.length()+calf.length();
      const distance = origin.clone().add(hip).sub(target);
      const reach = Math.sqrt(Math.max(0,length*length*.9998-distance.x**2-distance.z**2));
      origin.y = Math.min(origin.y,target.y+reach-hip.y);
      legs.push({s,a,b,c,hip,target,femur,calf,lift});
    }
    // A two-link solve keeps both the shins and thighs at their own lengths.
    for (const {s,a,b,c,hip,target,femur,calf,lift} of legs) {
      const toFoot = target.sub(hip.add(origin));
      const length = Math.max(.0001,toFoot.length()), dir = toFoot.clone().normalize();
      const pole = V(.11*s,0,1).applyQuaternion(pivot);
      pole.addScaledVector(dir,-pole.dot(dir)).normalize();
      const along = (length*length+femur.lengthSq()-calf.lengthSq())/(2*length);
      const knee = dir.multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,femur.lengthSq()-along*along)));
      rotate(a,align(femur.applyQuaternion(pivot),knee).multiply(pivot));
      rotate(b,align(calf.applyQuaternion(pivot),toFoot.sub(knee)).multiply(pivot));
      rotate(c,turn(yaw+5*s,lift>4 ? Math.min(28,(lift-4)*3) : -lift*3));
    }
    origin.applyMatrix4(worldLocal).toArray(positions,positions.length);
    for (const [b,q] of delta) record(b,q);
  }
  clip.tracks.push(new T.VectorKeyframeTrack(root.name+'.position',times,positions));
  for (const [b,values] of tracks)
    clip.tracks.push(new T.QuaternionKeyframeTrack(b.name+'.quaternion',times,values));
}
