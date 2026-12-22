/* Runs in headless Chrome: draws every garment into one texture atlas, computing colour, normals and roughness per texel. */
const VS = `#version 300 es
in vec2 aT; in vec3 aP; in vec3 aN; in vec2 aS; in vec4 aA; in float aO; in float aC;
out vec3 vP; out vec3 vN; out vec2 vS; out vec4 vA; out float vO; flat out float vC;
void main(){ vP = aP; vN = aN; vS = aS; vA = aA; vO = aO; vC = aC; gl_Position = vec4(aT * 2.0 - 1.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
in vec3 vP; in vec3 vN; in vec2 vS; in vec4 vA; in float vO; flat in float vC;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oN; layout(location=2) out vec4 oR; layout(location=3) out vec4 oM;
uniform int uKind; uniform sampler2D tC, tN; uniform vec4 uHas; uniform vec3 uCol[4]; uniform float uTint[4]; uniform float uMean[4]; uniform vec2 uClamp; uniform vec4 uP;
float h3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ return n3(p)*.5+n3(p*2.1+7.)*.25+n3(p*4.3+3.)*.125+n3(p*8.7)*.0625; }
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(.04045, c)); }
vec3 srgb(vec3 c){ c = clamp(c,0.,1.); return mix(c*12.92, 1.055*pow(c, vec3(1./2.4))-.055, step(.0031308, c)); }
float line(float d, float w){ return 1. - smoothstep(w * .6, w, abs(d)); }
void main(){
  vec4 s = texture(tC, vS); vec3 c = lin(s.rgb); float a = 1., H = 0., rough = .8, tint = 0.; vec2 nx = vec2(0.);
  float lum = dot(c, vec3(.3,.5,.2));
  if (uKind == 0) {            // skin, and whatever is worn tight over it
    vec3 k = c * uCol[0]; float r = .47 + .12 * n3(vP * 900.) - .06 * smoothstep(.0, .25, c.r - c.g - .12);
    H = (n3(vP * 1500.) * .5 + n3(vP * 700.) * .5) * .00007 + lum * .0009;
    float neck = uP.w - .22 * vP.z - vP.y; float suit = step(.5, vA.x) * smoothstep(-.0015, .0015, neck), glove = smoothstep(.42, .58, vA.y);
    float ax = abs(vP.x), ang = atan(vP.x, vP.z + .02);
    // Suit panels follow the body: side panels, knee pads, contrast sleeves.
    float side = smoothstep(.0, .002, ax - (uP.x + .03 * sin(vP.y * 9.)) ) * step(vP.y, uP.y) ;
    float seam = line(ax - (uP.x + .03 * sin(vP.y * 9.)), .0035) * step(vP.y, uP.y);
    float zip = line(vP.x, .004) * step(vN.z, 0.) * step(uP.z, vP.y);
    vec3 w = mix(uCol[1], uCol[2], side);
    float knee = vA.w * step(vP.y, uP.z) * smoothstep(.2, .5, vN.z);
    w = mix(w, uCol[1] * .7, knee);
    w *= .85 + .3 * fbm(vP * 40.); w = mix(w, w * 1.9 + .012, seam); w = mix(w, vec3(.05), zip);
    float wr = n3(vec3(vP.x * 14., vP.y * 62. + 3. * n3(vP * 12.), vP.z * 14.)); 
    float hs = wr * (.0008 + .0042 * vA.w) + n3(vP * 2600.) * .00006 - seam * .0006 + knee * .0006 * step(.5, fract(vP.y * 70.));
    k = mix(k, w, suit); r = mix(r, .62 + .12 * wr, suit); H = mix(H, hs, suit);
    float cuff = suit * smoothstep(.014, .012, neck);
    k = mix(k, k * .4, cuff * .6);
    vec3 g = vec3(.02,.022,.026) * (.75 + .5 * n3(vP * 420.)) * (.8 + .4 * fbm(vP * 50.));
    k = mix(k, g, glove); r = mix(r, .78, glove); H = mix(H, n3(vP * 420.) * .0004 + n3(vP * 90.) * .001, glove);
    c = k; rough = r;
  } else if (uKind == 1) {     // tailored clothes: keep the photographed folds, change the cloth
    int i = int(vC + .5); float m = uMean[i], sat = max(s.r, max(s.g, s.b)) - min(s.r, min(s.g, s.b));
    float q = clamp(lum / m, uClamp.x, uClamp.y); if (i == 1) q = clamp(pow(lum / m, .55), .5, 1.3);
    c = uCol[i] * q; tint = uTint[i];
    rough = i == 0 ? .66 : .84; H = n3(vP * vec3(1500., 900., 1500.)) * .00009 + (q - 1.) * .0006;
  } else if (uKind == 2) {     // shoes
    c = mix(vec3(min(lum, uP.z)), c, uP.x) * uCol[0]; rough = uP.y; H = lum * .0012;
  } else if (uKind == 3) {     // buoyancy aid: foam panels under nylon
    float ph = vA.x, y = vA.y, e = vA.z, fr = abs(ph);           // ph in radians round the body, y 0..1, e metres to the edge
    float panel = smoothstep(.0, .02, 1.02 - min(fr, 3.1416 - fr));
    float zip = line(ph * .16, .008), seg = min(line(y - .36, .016), 1.) * panel, pipe = line(e - .010, .0045);
    c = mix(uCol[1], uCol[0], panel); tint = panel * uTint[0];
    float belt = line(y - .13, .042); c = mix(c, vec3(.022), belt); tint *= 1. - belt;
    float buckle = belt * line(ph * .16, .028); c = mix(c, vec3(.05,.052,.056), buckle);
    c = mix(c, vec3(.02), zip * (1. - belt)); tint *= 1. - zip; c = mix(c, vec3(.03), pipe); tint *= 1. - pipe;
    float badge = step(abs(ph - .5) * .16, .032) * step(abs(y - .72), .032); c = mix(c, vec3(.82), badge); tint *= 1. - badge;
    c *= .9 + .2 * fbm(vP * 60.);
    float wr = fbm(vec3(vP.x * 22., vP.y * 34., vP.z * 22.));
    H = wr * .0045 - seg * .009 - zip * .003 + belt * .002 + buckle * .003 + n3(vP * 1700.) * .0001 - pipe * .0015; rough = .72 - .25 * buckle;
  } else if (uKind == 4) {     // webbing and inflatable lifejacket
    float x = vA.x, y = vA.y; c = uCol[0]; tint = uTint[0];
    float edge = smoothstep(.72, .8, abs(x)); if (vA.z > .5) { c = vec3(.028) * (.8 + .4 * step(.5, fract(y * 220.))); tint = 0.; H = step(.5, fract(y * 220.)) * .0004; rough = .8; }
    else { c = mix(c, c * .35, edge); tint *= 1. - edge; H = fbm(vP * vec3(30., 44., 30.)) * .005 + n3(vP * 1600.) * .0001 - line(abs(x) - .76, .05) * .002; rough = .6; c *= .9 + .2 * fbm(vP * 50.); float lab = step(abs(x), .5) * step(abs(y - uP.x), .022); c = mix(c, vec3(.8), lab); tint *= 1. - lab; }
  } else if (uKind == 5) {     // cap
    float th = vA.x, el = vA.y; c = uCol[0]; tint = uTint[0];
    float seam = line(sin(th * 3.) * (1. - el) * .05, .0022) * (1. - vA.z), st = line(fract(vA.y * 6.) - .5, .09) * vA.z;
    H = -seam * .0012 - st * .0005 + n3(vP * vec3(1200., 1400., 1200.)) * .00016 + fbm(vP * 30.) * .0012; c *= (.86 + .2 * n3(vP * 300.)) * (1. - .35 * seam) * (1. - .2 * st);
    float em = (1. - vA.z) * smoothstep(.0008, 0., max(abs(vP.x) - .024, abs(vP.y - uP.x + .006) - .0045)) * step(0., vN.z); c = mix(c, uCol[1], em); tint *= 1. - em; H += em * .0008; rough = .88;
  } else if (uKind == 6) { c = mix(vec3(.012), uCol[0], uP.x); rough = .07 + .25 * smoothstep(1.1, 1.25, abs(vA.x)); }   // glasses
  else if (uKind == 7) {       // hair
    a = s.a; float q = lum / max(uMean[0], .003); c = mix(c, uCol[0] * mix(1., q, .85), uP.x); H = lum * .004; rough = .5; }
  else if (uKind == 8) { rough = .12; c *= .85; }                                                 // eyes
  if (uHas.x > .5 && uKind == 1) { vec3 n = texture(tN, vS).xyz * 2. - 1.; nx = n.xy / max(n.z, .3) * uP.w; }
  vec2 mpp = vec2(length(dFdx(vP)), length(dFdy(vP))) + 1e-7;
  vec2 g = clamp(-vec2(dFdx(H), dFdy(H)) / mpp, -1.2, 1.2) + nx;
  vec3 N = normalize(vec3(g, 1.));
  float ao = clamp(vO, 0., 1.);
  oC = vec4(srgb(c * mix(1., ao, .28)), a); oN = vec4(N * .5 + .5, 1.); oR = vec4(ao, rough, tint, 1.); oM = vec4(1.);
}`;
const FILL = `#version 300 es
precision highp float; uniform sampler2D t0, t1, t2, tm; layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c; layout(location=3) out vec4 m;
void main(){ ivec2 p = ivec2(gl_FragCoord.xy), S = textureSize(t0, 0);
  if (texelFetch(tm, p, 0).r > .5) { a = texelFetch(t0,p,0); b = texelFetch(t1,p,0); c = texelFetch(t2,p,0); m = vec4(1.); return; }
  vec4 x=vec4(0.),y=vec4(0.),z=vec4(0.); float n=0.; for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++) { ivec2 q = clamp(p+ivec2(i,j), ivec2(0), S-1); if (texelFetch(tm,q,0).r > .5) { vec4 u = texelFetch(t0,q,0); x += vec4(u.rgb, 0.) ; y += texelFetch(t1,q,0); z += texelFetch(t2,q,0); n++; } }
  if (n > 0.) { a = vec4(x.rgb/n, 0.); b = y/n; c = z/n; m = vec4(1.); } else { a = vec4(.2,.2,.2,0.); b = vec4(.5,.5,1.,1.); c = vec4(1.,.8,0.,1.); m = vec4(0.); } }`;
const QUAD = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

window.bake = async (size, parts, quality) => {
  const cv = document.createElement('canvas'), gl = cv.getContext('webgl2');
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
  const target = (n) => { const fb = gl.createFramebuffer(), t = []; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); for (let i = 0; i < n; i++) { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size, size); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); t.push(x); } gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return { fb, t }; };
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const image = async (u) => { const im = await createImageBitmap(await (await fetch(u)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const c = new OffscreenCanvas(im.width, im.height), g = c.getContext('2d', { willReadFrequently: true }); g.translate(0, im.height); g.scale(1, -1); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, im.width, im.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, im.width, im.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, d.data); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); return { t, d }; };
  const P = prog(VS, FS), F = prog(QUAD, FILL), A = target(4), B = target(4), U = (n) => gl.getUniformLocation(P, n);
  gl.viewport(0, 0, size, size); gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(P);
  gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
  const lin = (c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  for (const p of parts) {
    const vb = gl.createBuffer(), data = new Float32Array(await (await fetch(p.data)).arrayBuffer()); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    let o = 0; for (const [n, k] of [['aT', 2], ['aP', 3], ['aN', 3], ['aS', 2], ['aA', 4], ['aO', 1], ['aC', 1]]) { const l = gl.getAttribLocation(P, n); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, 64, o); } o += k * 4; }
    const mean = [0.2, 0.2, 0.2, 0.2];
    const col = p.albedo && await image(p.albedo), nor = p.normal && await image(p.normal);
    if (col) { const s = [0, 0, 0, 0], n = [0, 0, 0, 0], { data: d, width: w, height: h } = col.d; for (let i = 0; i < data.length; i += 48) { const x = (data[i + 8] + data[i + 24] + data[i + 40]) / 3, y = (data[i + 9] + data[i + 25] + data[i + 41]) / 3, k = data[i + 15], q = ((Math.min(h - 1, Math.max(0, y * h | 0))) * w + Math.min(w - 1, Math.max(0, x * w | 0))) * 4; if (d[q + 3] < 90) continue; s[k] += lin(d[q] / 255) * .3 + lin(d[q + 1] / 255) * .5 + lin(d[q + 2] / 255) * .2; n[k]++; } for (let k = 0; k < 4; k++) if (n[k]) mean[k] = s[k] / n[k]; }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, col ? col.t : null); gl.uniform1i(U('tC'), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, nor ? nor.t : null); gl.uniform1i(U('tN'), 1);
    gl.uniform1i(U('uKind'), p.kind); gl.uniform4f(U('uHas'), nor ? 1 : 0, 0, 0, 0); gl.uniform3fv(U('uCol'), p.col.flat()); gl.uniform1fv(U('uTint'), p.tint); gl.uniform1fv(U('uMean'), mean); gl.uniform2fv(U('uClamp'), p.clamp); gl.uniform4fv(U('uP'), p.p);
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 16);
  }
  const px = new Uint8Array(size * size * 4);
  gl.useProgram(F); let S = A, D = B;
  for (let i = 0; i < 12; i++) { gl.bindFramebuffer(gl.FRAMEBUFFER, D.fb); ['t0', 't1', 't2', 'tm'].forEach((n, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, S.t[k]); gl.uniform1i(gl.getUniformLocation(F, n), k); }); gl.drawArrays(gl.TRIANGLES, 0, 3); [S, D] = [D, S]; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, S.fb);
  const out = {};
  for (const [k, name, sz] of [[0, 'albedo', size], [1, 'normal', size / 2], [2, 'orm', size / 2]]) {
    gl.readBuffer(gl.COLOR_ATTACHMENT0 + k); gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const c = new OffscreenCanvas(size, size), g = c.getContext('2d'), id = g.createImageData(size, size);
    for (let y = 0; y < size; y++) id.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    if (k) for (let i = 3; i < id.data.length; i += 4) id.data[i] = 255;
    g.putImageData(id, 0, 0);
    const c2 = new OffscreenCanvas(sz, sz), g2 = c2.getContext('2d'); g2.imageSmoothingQuality = 'high'; g2.drawImage(c, 0, 0, sz, sz);
    const b = await c2.convertToBlob({ type: 'image/webp', quality: quality[k] }); out[name] = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(b); });
  }
  return out;
};
