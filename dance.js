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

const clamp = (u, min=0, max=1) => Math.min(max, Math.max(min,u));
const ease = u => { u=clamp(u); return u*u*(3-2*u); };
const windowAt = (t,a,b,fade) => ease((t-a)/fade)*ease((b-t)/fade);
const FPS = 32;
const softMin = (a,b,width) => {
  const near = Math.max(width-Math.abs(a-b),0);
  return Math.min(a,b) - near*near/(4*width);
};

// A short symmetric filter rounds the stops between poses. Independent
// cursors allow the hips to anticipate and the wrists to follow each beat.
function easedSampler(keys, width) {
  const channels = Array.from({length:5}, () => sampler(keys));
  return time => {
    const [a,b,c,d,e] = channels.map((read,i) => read(clamp(time+(i-2)*width,0,END)));
    return c.map((v,i) => (a[i]+4*b[i]+6*v+4*d[i]+e[i])/16);
  };
}

function neutralClip(p) {
  for (const name of ['Cafe_Idle','Formation_Idle','Normal_Idle']) {
    const found = p.clips.find(c => c.name === name);
    if (found) return found;
  }
}

function fingers(p,side,idle) {
  if (!idle) return [];
  const result = [];
  for (const [name,b] of p.bones) {
    if (!name.startsWith('Bip001_'+side+'Finger') || !p.rest.has(b)) continue;
    const channel = idle.tracks.find(t => t.name === name+'.quaternion');
    if (!channel) continue;
    const relaxed = Q().fromArray(channel.createInterpolant().evaluate(0)).normalize();
    const rest = p.rest.get(b).q;
    if (relaxed.angleTo(rest) < .01) continue;
    result.push({b,rest,relaxed,values:[]});
  }
  return result;
}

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
  const idle = neutralClip(p);
  const sides = [-1,1].map(s => {
    const side = s<0 ? 'R_' : 'L_';
    const chain = names => names.map(name=>bone(side+name));
    return {s, clavicle:bone(side+'Clavicle'), digits:fingers(p,side,idle),
      arm:chain(['UpperArm','Forearm','Hand']), leg:chain(['Thigh','Calf','Foot'])};
  });
  const times = [], positions = [], tracks = new Map(), inverseParent = new Map();
  const upper = easedSampler(top,.055), lower = easedSampler(steps,.034);
  const anticip = easedSampler(top,.067), head = easedSampler(top,.054);
  const forearms = easedSampler(top,.062), wrists = easedSampler(top,.072);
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

  for (let frame=0; frame<=END*FPS; frame++) {
    const t = frame/FPS;
    times.push(t);
    delta.clear();
    const active = windowAt(t,.05,END-.05,.57);
    const wave = windowAt(t,20.25,23.18,.27)+windowAt(t,24.48,28.90,.36);
    const looseArms = windowAt(t,4.85,6.46,.24);
    const salute = windowAt(t,8.72,10.1,.28);
    const beat = 2*Math.PI*t;
    const stepPulse = active*Math.sin(beat*2-.62);
    const breath = active*Math.sin(.42*beat+.8);
    const rocking = wave*Math.sin(beat-.48);
    const [yaw,pitch,lean,,,gaze,...hands] = upper(t);
    const [ahead] = anticip(t+.035);
    const [look,,,nod,tilt,focus] = head(t-.035);
    const elbows = forearms(t-.039), palms = wrists(t-.075);
    const [move,bendKnee,...feet] = lower(t);
    const sway = move+1.05*rocking+1.14*salute*Math.sin(beat-.29)+.34*active*Math.sin(beat+.5);
    const dip = bendKnee+.28*stepPulse+.16*breath+.66*wave*(1-Math.cos(2*beat+.4));
    const twist = ahead-1.4*active*Math.sin(beat+.3)-2*rocking;
    const roll = lean+.6*breath+2.25*rocking;
    const incline = pitch+.65*stepPulse+.54*breath;
    const pelvis = turn(twist,-.2*incline,-.22*roll-.33*sway);
    const chest = turn(yaw+2.7*rocking,incline,roll);
    const origin = at(root).add(V(sway,-dip,.32*breath+.32*stepPulse).multiplyScalar(cm));
    // Anchor the feet during isolated upper-body gestures, and let the
    // stance turn all the way round with the spin.
    const stance = yaw - 12*Math.sin(2*yaw*rad);
    const pivot = turn(stance);
    const lead = clamp((ahead-yaw)*.9,-5,5);
    const headYaw = .42*look+.58*yaw+focus+lead+1.25*rocking;
    const headNod = nod+.92*breath+wave*1.8*Math.sin(2*beat-.86);
    const headTilt = tilt+.74*active*Math.sin(beat-1.25)+1.65*rocking;
    rotate(root,pelvis);
    rotate(bone('Spine'),turn((twist+yaw)/2,incline*.51,roll*.45));
    rotate(bone('Spine1'),chest);
    rotate(bone('Neck'),turn(yaw+gaze*.45+lead*.48,(incline+headNod)/2,(roll+headTilt)/2));
    rotate(bone('Head'),turn(headYaw,headNod,headTilt));
    const legs = [];
    for (const {s,arm,leg,clavicle,digits} of sides) {
      if (arm.every(b=>rest.has(b))) {
        const [a,b,c] = arm;
        const j = s<0?0:7;
        let [x,y,z] = hands.slice(j,j+3);
        let [u,v,w] = elbows.slice(j+9,j+12);
        const bend = palms[j+12];
        // The late waves travel from the shoulder through the elbow to
        // the hand. Give each hand its own phase and the arc a soft apex.
        const phase = 1.5*beat+.46*s+.21*Math.sin(beat);
        // When the torso is side-on, "forward" crosses the face in
        // screen space. Move the near elbow out, keeping the eyes clear.
        if (s<0) {
          const nearFace = wave*ease((y+.83)/.42);
          x += .21*wave+.39*nearFace;
          y -= .49*nearFace;
          u += .18*wave+.45*nearFace;
          v += .03*wave;
          z -= .06*nearFace;
        } else {
          x -= .14*wave;
          u -= .12*wave;
          y += .04*wave;
        }
        const swing = looseArms*Math.sin(beat-.8);
        x += .09*s*swing;
        z += .20*s*swing;
        w += .25*s*looseArms*Math.sin(beat-1.2);
        if (s<0) {
          u += .14*salute*Math.sin(beat-1.1);
          v += .09*salute*Math.cos(beat-1.1);
        } else {
          y += .10*salute*Math.sin(beat-.56);
          w += .10*salute*Math.cos(beat-.94);
        }
        const arc = wave*Math.sin(phase);
        const rise = wave*Math.cos(phase);
        x += .068*arc;
        y += .064*rise+.027*active*Math.sin(beat-.54*s);
        z += .037*wave*Math.sin(phase-.72);
        u += .15*arc;
        v += .11*rise;
        w += .07*wave*Math.cos(phase-.86);
        // A fold and a reach point in opposite directions. The straight
        // blend nearly vanishes midway, which would whip the elbow around.
        // Carry the wrist forward on an arc through this short interval.
        const across = Math.max(0,1-u*u-v*v);
        w = Math.hypot(w,.49*across*across);
        const shrug = clamp(.5*(y+1)+.13*v,0,1);
        rotate(clavicle,chest.clone().multiply(turn(-s*(3*z+2*arc),0,s*(8*shrug+1.4*stepPulse+1.8*rise))));
        const aim = (axis,dir) => chest.clone().multiply(align(V(0,0,1),dir)).multiply(align(axis,V(0,0,1)));
        rotate(a,aim(offset(a,b),V(s*x,y,z)));
        const elbow = aim(offset(b,c),V(s*u,v,w));
        rotate(b,elbow);
        const trail = clamp((palms[j+10]-v)*13,-8,8);
        const flick = 5*salute*Math.sin(beat-.94)+wave*(11*Math.sin(phase-.6)+3*Math.sin(2*phase-1.35));
        const wrist = turn(s*(rise*5+trail*.3),trail,s*(bend+flick+1.6*stepPulse));
        rotate(c,chest.clone().multiply(wrist).multiply(chest.clone().invert()).multiply(elbow));
        const grip = clamp(.47-.32*palms[j+9]-.23*palms[j+10]+.14*arc,.12,.88);
        for (const f of digits) f.rest.clone().slerp(f.relaxed,grip).normalize().toArray(f.values,f.values.length);
      }
      if (!leg.every(b=>rest.has(b))) continue;
      const [a,b,c] = leg, [x,lift,z] = feet.slice(s<0?0:3);
      const hip = offset(root,a).applyQuaternion(pelvis);
      const target = V(x*cm,0,offset(root,c).z+z*cm).applyQuaternion(pivot).add(at(root));
      target.y = at(c).y+lift*cm;
      const femur = offset(a,b), calf = offset(b,c);
      const length = femur.length()+calf.length();
      const distance = origin.clone().add(hip).sub(target);
      const reach = Math.sqrt(Math.max(0,length*length*.995-distance.x**2-distance.z**2));
      origin.y = softMin(origin.y,target.y+reach-hip.y,1.75*cm);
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
      const toe = -6*Math.sin(Math.min(1,lift/7)*Math.PI)+22*ease((lift-4)/12);
      rotate(c,turn(stance+5*s,toe));
    }
    origin.applyMatrix4(worldLocal).toArray(positions,positions.length);
    for (const [b,q] of delta) record(b,q);
  }
  clip.tracks.push(new T.VectorKeyframeTrack(root.name+'.position',times,positions));
  for (const [b,values] of tracks)
    clip.tracks.push(new T.QuaternionKeyframeTrack(b.name+'.quaternion',times,values));
  for (const {digits} of sides) for (const {b,values} of digits) {
    if (values.length) clip.tracks.push(new T.QuaternionKeyframeTrack(b.name+'.quaternion',times,values));
  }
  clip.tracks.push(...danceEyeTracks(p), ...danceMouthTracks(p));
}

// Full closures, short blinks and half-blinks. Times describe the start
// and end of the hold. The eye opens more slowly than it closes.
const blinks = [
  [.57,.61,.67], [1.71,2.48,1], [3.54,3.59,.58], [4.43,4.50,1],
  [6.14,6.20,.83], [7.66,7.76,.54], [8.98,9.79,1], [10.71,11.01,1],
  [12.67,12.72,.94], [13.84,14.06,1], [14.98,15.06,1], [16.63,16.68,.78],
  [17.99,18.20,1], [19.48,19.61,1], [21.08,21.14,.46], [23.18,23.29,1],
  [24.51,24.57,.69], [26.51,26.61,.61], [27.63,27.69,.63], [28.78,29.11,1],
];

// Time, glance to the performer's left, glance up, brow lift and softness.
// The gaze catches up with the audience before the turn has finished.
const glances = [
  [0,.23,0,.1,.05],[.54,.23,0,.1,.05],[.91,0,.18,.56,0],
  [1.21,-.14,-.20,.06,.13],[1.53,.36,.09,.45,.02],[1.93,0,-.4,-.27,.13],
  [2.45,-.2,-.16,-.09,.1],[2.69,-.72,.2,.68,0],[3.23,-.38,.1,.16,.12],
  [3.81,.14,.14,.35,0],[4.19,.68,-.02,.27,.14],[4.7,.04,.39,.82,0],
  [5.18,.13,.06,.12,.08],[5.67,-.46,.07,.30,.12],[6.01,.32,-.1,.02,.05],
  [6.56,0,.24,.65,0],[7.02,.35,-.22,.16,.11],[7.34,-.34,-.08,.29,.05],
  [7.94,0,.35,.8,.01],[8.45,.06,-.10,.25,.13],[8.84,.4,.21,.55,.04],
  [9.5,.07,.03,-.18,.1],[10,.19,.29,.64,0],[10.46,.57,-.11,.2,.08],
  [10.88,-.21,-.3,-.09,.14],[11.24,-.51,.1,.46,0],[11.83,.42,.12,.51,.01],
  [12.27,-.11,.31,.7,0],[12.9,.53,-.05,.08,.15],[13.43,-.27,.12,.37,.03],
  [13.91,-.4,-.11,-.03,.09],[14.3,-.85,.24,.7,0],[14.7,-.5,.18,.1,.16],
  [15.24,.14,.33,.79,0],[15.8,.22,.12,.33,.09],[16.13,-.4,-.03,.11,.16],
  [16.52,.42,.14,.5,0],[17,.01,-.14,.2,.08],[17.4,-.1,.27,.74,0],
  [17.9,.63,.14,.49,.07],[18.38,.57,.31,.68,0],[18.95,.12,-.17,.09,.12],
  [19.28,.74,.04,.65,0],[19.68,.7,.13,.16,.05],[20.09,-.6,.33,.63,.02],
  [20.64,-.34,.1,.22,.21],[21.19,-.11,-.09,.13,.25],[21.53,-.5,.12,.57,.13],
  [22.07,-.3,.03,.12,.22],[22.53,-.63,.17,.51,0],[23.18,-.16,.05,-.06,.13],
  [23.58,.28,.33,.75,0],[24.02,-.3,-.14,.1,.11],[24.46,-.53,.14,.56,.04],
  [25,-.21,.22,.3,.15],[25.66,-.6,.11,.52,.22],[26.25,-.15,-.24,-.15,.21],
  [26.71,-.42,.23,.65,0],[27.21,-.11,.04,.13,.12],[27.81,-.55,.19,.43,.01],
  [28.31,-.32,.15,.52,.04],[28.88,0,-.34,-.2,.14],[29.45,.23,0,.1,.05],
  [END,.23,0,.1,.05],
];

function channel(clip,b,property) {
  return clip?.tracks.find(t=>t.name===b.name+'.'+property)?.createInterpolant();
}

// Sample through the GLTF interpolants. In a cubic-spline track the first
// raw values are tangents and would displace the eyelids far off the face.
function lidPoses(p,side,idle) {
  const up = p.bones.get('Bip001_eye_'+side), lo = p.bones.get('Bip001_bone_eye_D_'+side);
  if (!p.rest.has(up) || !p.rest.has(lo)) return [];
  const pair = [up,lo];
  const candidates = [idle, ...p.clips.filter(c=>c!==idle && /^(Formation_Idle|Normal_Idle|Cafe_Reaction|Cafe_Walk)$/.test(c.name))].filter(Boolean);
  const basis = pair.map(b => new T.Matrix3().setFromMatrix4(p.rest.get(b).pw));
  const peaks = [];
  let relaxed, wide, idleWide;
  for (const clip of candidates) {
    const curves = pair.map(b => channel(clip,b,'position'));
    if (!curves.some(Boolean)) continue;
    const times = new Set([0]);
    for (const e of curves) e?.parameterPositions.forEach(t=>times.add(t));
    let peak;
    for (const time of times) {
      const delta = (e,i) => e ? V().fromArray(e.evaluate(time)).sub(p.rest.get(pair[i]).p).applyMatrix3(basis[i]).y : 0;
      const amount = delta(curves[1],1)-delta(curves[0],0);
      if (!Number.isFinite(amount) || Math.abs(amount)>p.height*.18) continue;
      const pose = {clip,time,amount};
      if (!peak || amount>peak.amount) peak = pose;
      if (!wide || amount<wide.amount) wide = pose;
      if (clip===idle && time===0) relaxed = pose;
      if (clip===idle && (!idleWide || amount<idleWide.amount)) idleWide = pose;
    }
    if (peak && peak.amount>p.height*.012) peaks.push(peak);
  }
  if (!peaks.length) return [];
  const best = Math.max(...peaks.map(v=>v.amount));
  const good = peaks.filter(v=>v.amount>.65*best).sort((a,b)=>a.amount-b.amount);
  const closed = good[Math.floor(good.length/2)];
  if (!relaxed || relaxed.amount>.68*closed.amount) relaxed = idleWide?.amount < .45*closed.amount ? idleWide : wide;
  // Preserve the characteristic smiling eyes of students whose idle
  // already has both lids together. Allow them to look up on accents.
  const narrow = idleWide && idleWide.amount>.72*closed.amount;
  if (relaxed.amount>.65*closed.amount) relaxed = null;
  const nodes = [...pair,...pair.flatMap(b=>b.children.filter(child=>p.rest.has(child)))];
  return nodes.map(b=>{
    const r = p.rest.get(b);
    const read = pose => {
      const loc = channel(pose?.clip,b,'position'), rot = channel(pose?.clip,b,'quaternion');
      return {
        p: loc ? V().fromArray(loc.evaluate(pose.time)) : r.p.clone(),
        q: rot ? Q().fromArray(rot.evaluate(pose.time)).normalize() : r.q.clone().normalize(),
      };
    };
    const open = read(relaxed), shut = read(closed);
    if (open.q.dot(shut.q)<0) shut.q.set(-shut.q.x,-shut.q.y,-shut.q.z,-shut.q.w);
    return {b,open,shut,narrow};
  });
}

const eyeCache = new WeakMap();
export function danceEyeTracks(p) {
  if (eyeCache.has(p)) return eyeCache.get(p);
  const idle = neutralClip(p), look = sampler(glances), frames = [], times = [];
  const tracks = [];
  for (let i=0;i<=FPS*END;i++) {
    const t = i/FPS;
    const [x,y,brow,soft] = look(t);
    let blink = 0;
    for (const [start,end,amount] of blinks) {
      if (t<start-.11 || t>end+.17) continue;
      blink = Math.max(blink,amount*ease((t-start+.105)/.105)*ease((end+.16-t)/.16));
    }
    times.push(t);
    frames.push({x,y,brow,closed:soft+(1-soft)*blink});
  }
  for (const side of ['L','R']) {
    for (const {b,open,shut,narrow} of lidPoses(p,side,idle)) {
      const positions = [], quaternions = [];
      for (const {closed,brow} of frames) {
        const f = narrow ? 1-(1-closed)*(.42+.25*brow) : closed;
        V().lerpVectors(open.p,shut.p,f).toArray(positions,positions.length);
        Q().slerpQuaternions(open.q,shut.q,f).normalize().toArray(quaternions,quaternions.length);
      }
      if (open.p.distanceToSquared(shut.p)>1e-13)
        tracks.push(new T.VectorKeyframeTrack(b.name+'.position',times,positions).optimize());
      if (open.q.angleTo(shut.q)>1e-5)
        tracks.push(new T.QuaternionKeyframeTrack(b.name+'.quaternion',times,quaternions).optimize());
    }
    // Transform small displacements back from bind space. Neither the
    // head mesh nor the size and spacing of the eyes is changed.
    for (const suffix of ['eye'+side,'eyeblow'+side+'1','eyeblow'+side+'2','eyebrow'+side+'1','eyebrow'+side+'2']) {
      const b = p.bones.get('Bip001_Xtra_'+suffix), r = p.rest.get(b);
      if (!r || b.parent?.name!=='Bip001_Head') continue;
      const pupil = suffix==='eye'+side;
      const inv = new T.Matrix3().setFromMatrix4(r.pw).invert();
      const anchor = channel(idle,b,'position');
      const start = anchor ? V().fromArray(anchor.evaluate(0)) : r.p;
      const neutral = start.distanceTo(r.p)<p.height*.017 ? start : r.p;
      const values = [];
      for (const {x,y,brow,closed} of frames) {
        const offset = pupil ? V(x*.0054,y*.0042,0).multiplyScalar(1-closed)
          : V(0,.0064*brow-.0027*closed+(side==='L'?1:-1)*x*.0017,0);
        offset.multiplyScalar(p.height).applyMatrix3(inv).add(neutral).toArray(values,values.length);
      }
      tracks.push(new T.VectorKeyframeTrack(b.name+'.position',times,values).optimize());
    }
  }
  eyeCache.set(p,tracks);
  return tracks;
}

// Time the expressions to the phrasing of the dance. Each set of quads
// uses a single visible shape. The viewer's fixed-mouth override still wins.
const shapes = {
  smile: ['704','300','705','404','100','401','101'],
  grin:  ['705','405','706','704','300','100'],
  joy:   ['706','105','703','606','705','605','201'],
  small: ['605','201','402','504','705','606'],
  round: ['504','201','402','505','605','200'],
  rest:  ['401','402','300','704','404','101'],
};
const phrases = [
  [0,'smile'],[.83,'small'],[1.14,'rest'],[1.41,'joy'],[1.89,'smile'],
  [2.17,'round'],[2.49,'small'],[2.72,'smile'],[3.17,'grin'],[3.52,'small'],
  [3.83,'smile'],[4.06,'round'],[4.39,'rest'],[4.67,'smile'],[5.14,'grin'],
  [5.45,'small'],[5.71,'rest'],[6.14,'smile'],[6.48,'small'],[6.69,'joy'],
  [7.02,'grin'],[7.28,'round'],[7.56,'smile'],[7.94,'joy'],[8.23,'small'],
  [8.47,'smile'],[8.79,'joy'],[9.31,'smile'],[9.60,'round'],[9.91,'grin'],
  [10.21,'small'],[10.58,'smile'],[11.12,'grin'],[11.48,'small'],[11.85,'round'],
  [12.15,'joy'],[12.46,'smile'],[12.85,'small'],[13.16,'smile'],[13.42,'grin'],
  [13.76,'rest'],[14.01,'small'],[14.28,'joy'],[14.65,'smile'],[14.94,'round'],
  [15.21,'smile'],[15.53,'grin'],[15.86,'small'],[16.16,'joy'],[16.46,'smile'],
  [16.81,'round'],[17.08,'grin'],[17.44,'smile'],[17.82,'small'],[18,'joy'],
  [18.26,'smile'],[18.5,'joy'],[18.82,'small'],[19.11,'smile'],[19.86,'grin'],
  [20.28,'small'],[20.54,'smile'],[20.91,'grin'],[21.22,'round'],[21.49,'joy'],
  [21.8,'smile'],[22.09,'small'],[22.41,'grin'],[22.85,'joy'],[23.16,'smile'],
  [23.47,'round'],[23.72,'small'],[24,'smile'],[24.25,'grin'],[24.59,'small'],
  [24.92,'smile'],[25.29,'round'],[25.56,'joy'],[25.87,'grin'],[26.16,'smile'],
  [26.51,'small'],[26.76,'grin'],[27.13,'joy'],[27.46,'grin'],[27.75,'round'],
  [28.04,'joy'],[28.53,'smile'],[28.78,'small'],[29.1,'rest'],[29.4,'smile'],
];
function danceMouthTracks(p) {
  if (!p.mouths?.size) return [];
  const sets = new Map([['main',p.mouths]]);
  for (const [code,mesh] of p.mouthExtras ?? []) {
    const set = mesh.name.split('_')[0];
    if (!sets.has(set)) sets.set(set,new Map());
    sets.get(set).set(code,mesh);
  }
  const result = [];
  for (const mouths of sets.values()) {
    const fallback = [...mouths].find(([,m])=>m.morphTargetInfluences[0]<.5)?.[0] ?? mouths.keys().next().value;
    const times = [], codes = [];
    for (const [t,shape] of phrases) {
      const code = shapes[shape].find(c=>mouths.has(c)) ?? fallback;
      if (codes[codes.length-1]!==code) {times.push(t); codes.push(code);}
    }
    for (const [code,mesh] of mouths) {
      const values = codes.map(c=>c===code?0:1);
      result.push(new T.NumberKeyframeTrack(mesh.name+'.morphTargetInfluences',times,values,T.InterpolateDiscrete).optimize());
    }
  }
  return result;
}
