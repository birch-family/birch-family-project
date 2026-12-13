// Zero-dependency SVG QR code for the party lobby (same as Foam Blitz's nerf-gun-fight/js/qr.js).
import qrcode from '../../vendor/qrcode.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Build an accessible <svg> element encoding `text`. */
export function buildQrSvg(text, label = 'Scan to join the Open Roadster party') {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const margin = 2;
  const size = n + margin * 2;

  let d = '';
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (qr.isDark(r, c)) {
        d += `M${c + margin},${r + margin}h1v1h-1z`;
      }
    }
  }

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);

  const bg = document.createElementNS(SVG_NS, 'rect');
  bg.setAttribute('width', String(size));
  bg.setAttribute('height', String(size));
  bg.setAttribute('fill', '#ffffff');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#0f172a');

  svg.append(bg, path);
  return svg;
}
