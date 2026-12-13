// Facade textures, drawn once on canvases at start-up (no image files). One texture covers one
// face of a block, a single 3.5 m storey. The alpha channel is a paint mask: where it is 1 the
// building's own colour tints the texture (walls, bricks, siding); where it is 0 the texture keeps
// its own colour (glass, white window frames, dark mullions), so windows look like glass on every
// building. The top and bottom faces of each block sample a plain grey corner: gravel roofs.
// A second "gloss" texture marks the glass, which reflects the sky (render.js gives it the sky).

import * as THREE from '../vendor/three.module.min.js';

const S = 256; // texture size (px) for one 3.5 m face
const ROOF_UV = [4 / S, 1 - 4 / S]; // the roof-grey corner

/** A box (unit cube) whose top and bottom faces show only the roof corner of its texture. */
export function facadeBoxGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const uv = g.attributes.uv;
  // faces: +x, -x, +y, -y, +z, -z (4 vertices each)
  for (const face of [2, 3]) for (let v = 0; v < 4; v++) uv.setXY(face * 4 + v, ROOF_UV[0], ROOF_UV[1]);
  return g;
}

/** Lambert material whose texture alpha says how much the instance colour tints it. */
export function facadeMaterial(style) {
  const { map, gloss } = facadeTexture(style);
  // with an envMap, glass (gloss = 1) mixes in that much of the reflected sky
  const m = new THREE.MeshLambertMaterial({ map, specularMap: gloss, combine: THREE.MixOperation, reflectivity: 0.5 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat paintMask = 1.0;\n#ifdef USE_MAP\n\tpaintMask = sampledDiffuseColor.a;\n#endif')
      .replace('#include <color_fragment>', '#if defined( USE_COLOR )\n\tdiffuseColor.rgb *= mix( vec3( 1.0 ), vColor, paintMask );\n#endif');
  };
  m.customProgramCacheKey = () => 'facade-paint-mask';
  return m;
}

function facadeTexture(style) {
  const colour = document.createElement('canvas');
  const mask = document.createElement('canvas');
  const shine = document.createElement('canvas');
  colour.width = colour.height = mask.width = mask.height = shine.width = shine.height = S;
  const g = colour.getContext('2d');
  const m = mask.getContext('2d');
  const sh = shine.getContext('2d');
  sh.fillStyle = '#000';
  sh.fillRect(0, 0, S, S);
  // fill a rectangle in colour, and mark it painted (1) or not (0) in the mask; it isn't glass
  const rect = (x, y, w, h, fill, painted) => {
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);
    m.fillStyle = painted ? '#fff' : '#000';
    m.fillRect(x, y, w, h);
    sh.fillStyle = '#000';
    sh.fillRect(x, y, w, h);
  };
  // mark a rectangle as glass (reflects the sky)
  const glossy = (x, y, w, h, amount = 1) => {
    const v = Math.round(amount * 255);
    sh.fillStyle = `rgb(${v},${v},${v})`;
    sh.fillRect(x, y, w, h);
  };
  const glass = (x, y, w, h, top = '#7d93a8', bottom = '#24313e') => {
    const gr = g.createLinearGradient(x, y, x + w * 0.3, y + h);
    gr.addColorStop(0, top);
    gr.addColorStop(1, bottom);
    rect(x, y, w, h, gr, false);
    glossy(x, y, w, h);
    // a soft sky reflection across the pane
    g.fillStyle = 'rgba(255, 255, 255, 0.12)';
    g.beginPath();
    g.moveTo(x, y + h * 0.55); g.lineTo(x + w * 0.55, y); g.lineTo(x + w * 0.8, y); g.lineTo(x, y + h * 0.85);
    g.fill();
  };
  DRAW[style](rect, glass, g, glossy);
  rect(0, 0, 8, 8, '#8d8c87', false); // roof gravel corner
  // combine into RGBA with the mask as alpha (a DataTexture, so the colour under alpha 0 survives)
  const c = g.getImageData(0, 0, S, S).data;
  const a = m.getImageData(0, 0, S, S).data;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const src = y * S * 4;
    const dst = (S - 1 - y) * S * 4; // flip: canvas rows run down, texture rows run up
    for (let x = 0; x < S * 4; x += 4) {
      data[dst + x] = c[src + x];
      data[dst + x + 1] = c[src + x + 1];
      data[dst + x + 2] = c[src + x + 2];
      data[dst + x + 3] = a[src + x];
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  // gloss: the specular map's red channel says how much sky each texel reflects
  const s = sh.getImageData(0, 0, S, S).data;
  const gd = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const src = y * S * 4, dst = (S - 1 - y) * S * 4;
    for (let x = 0; x < S * 4; x += 4) { gd[dst + x] = gd[dst + x + 1] = gd[dst + x + 2] = s[src + x]; gd[dst + x + 3] = 255; }
  }
  const gloss = new THREE.DataTexture(gd, S, S, THREE.RGBAFormat);
  gloss.magFilter = THREE.LinearFilter;
  gloss.minFilter = THREE.LinearMipmapLinearFilter;
  gloss.generateMipmaps = true;
  gloss.needsUpdate = true;
  return { map: t, gloss };
}

// Each style: draw one storey. Painted areas use light neutral colours so the building colour shows.
const DRAW = {
  glass(rect, glass, g, glossy) {
    // curtain wall: tall panes between thin dark mullions, a painted spandrel at the floor line
    const pane = g.createLinearGradient(0, 0, 0, S);
    pane.addColorStop(0, '#f0f6fb');
    pane.addColorStop(1, '#b9c9d6');
    rect(0, 0, S, S, pane, true);
    glossy(0, 0, S, S, 0.75); // tinted glass: the building's colour, and the sky in it
    g.fillStyle = 'rgba(255, 255, 255, 0.18)';
    for (const [x, w] of [[0, 64], [128, 64]]) g.fillRect(x, 30, w, S - 30);
    rect(0, 0, S, 26, '#d9dde1', true); // spandrel (slab edge)
    rect(0, 24, S, 4, '#39424b', false);
    for (let x = 0; x <= S; x += 64) rect(x - 2, 0, 4, S, '#39424b', false);
  },
  brick(rect, glass, g) {
    rect(0, 0, S, S, '#efe9e2', true); // mortar
    for (let row = 0, y = 0; y < S; row++, y += 11) {
      for (let x = row % 2 ? -12 : 0; x < S; x += 25) {
        const v = 196 + ((x * 7 + y * 13) % 23);
        rect(x + 1, y + 1, 23, 9, `rgb(${v},${v - 8},${v - 14})`, true);
      }
    }
    for (const x of [38, 148]) {
      rect(x - 6, 52, 82, 10, '#b6aca3', true); // lintel
      rect(x - 4, 62, 78, 118, '#f3f1ec', false); // white frame
      glass(x + 2, 68, 66, 106);
      rect(x + 33, 68, 4, 106, '#f3f1ec', false); // glazing bar
      rect(x + 2, 116, 66, 4, '#f3f1ec', false);
      rect(x - 8, 180, 86, 9, '#dcd6cd', false); // sill
    }
  },
  concrete(rect, glass) {
    rect(0, 0, S, S, '#e9e7e2', true);
    for (let x = 0; x < S; x += 64) rect(x, 0, 2, S, '#d3d1cc', true); // panel joints
    rect(0, 66, S, 112, '#4c5560', false); // ribbon window
    glass(0, 70, S, 104, '#8fa3b5', '#2a3744');
    for (let x = 0; x < S; x += 64) rect(x - 2, 66, 4, 112, '#4c5560', false);
    rect(0, 178, S, 6, '#d6d4cf', true);
  },
  shop(rect, glass) {
    rect(0, 0, S, S, '#ebe7e1', true);
    rect(14, 14, 228, 34, '#fbfbf9', true); // sign board, in the building's colour
    rect(14, 46, 228, 4, '#3a3f45', false);
    for (let x = 0; x < S; x += 32) rect(x, 60, 16, 26, '#ffffff', true); // striped awning
    for (let x = 16; x < S; x += 32) rect(x, 60, 16, 26, '#f5f5f2', false);
    rect(0, 84, S, 4, '#9a9a96', false);
    rect(8, 92, 240, 164, '#30353b', false); // shopfront frame
    glass(16, 100, 156, 146, '#aebfce', '#33414f');
    rect(16, 214, 156, 32, '#5b4b3a', false); // stall riser
    glass(184, 108, 56, 148, '#8296a8', '#1f2a35'); // door
    rect(228, 176, 6, 18, '#c9a227', false); // handle
  },
  house(rect, glass) {
    rect(0, 0, S, S, '#f6f3ec', true);
    for (let y = 0; y < S; y += 14) rect(0, y, S, 2, '#d9d4ca', true); // siding boards
    rect(62, 66, 22, 112, '#3f5148', false); // shutters
    rect(172, 66, 22, 112, '#3f5148', false);
    rect(84, 62, 88, 120, '#fbfbf8', false); // frame
    glass(90, 68, 76, 108);
    rect(126, 68, 4, 108, '#fbfbf8', false);
    rect(90, 120, 76, 4, '#fbfbf8', false);
    rect(80, 182, 96, 8, '#e6e1d8', false); // sill
  },
  metal(rect, glass, g) {
    // corrugated sheet: vertical ridges with light and shade
    for (let x = 0; x < S; x += 16) {
      const gr = g.createLinearGradient(x, 0, x + 16, 0);
      gr.addColorStop(0, '#d2d7db');
      gr.addColorStop(0.5, '#f3f5f6');
      gr.addColorStop(1, '#b8bec3');
      rect(x, 0, 16, S, gr, true);
    }
    rect(0, 0, S, 3, '#8f969c', true);
    rect(0, 126, S, 3, '#a3aab0', true);
  },
  plank(rect, glass, g) {
    for (let x = 0; x < S; x += 32) {
      const v = 226 + ((x * 11) % 19);
      rect(x, 0, 32, S, `rgb(${v},${v - 6},${v - 14})`, true);
      rect(x, 0, 2, S, '#9c8f7c', true); // gap between boards
      g.fillStyle = 'rgba(120, 90, 60, 0.12)'; // grain
      for (let k = 0; k < 4; k++) g.fillRect(x + 6 + k * 6, (x * 3 + k * 37) % S, 1, 60);
    }
    rect(0, 120, S, 10, '#c8baa4', true); // cross rail
  },
};
