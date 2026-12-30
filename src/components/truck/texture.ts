import * as THREE from 'three';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function drawMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, stroke: string) {
  ctx.save();
  ctx.translate(cx - 32 * s, cy - 30 * s);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 3.6;
  ctx.stroke(
    new Path2D(
      'M32 7c1.8 0 3.4 1 4.3 2.6l19.2 33.3c1.9 3.3-.5 7.6-4.3 7.6H12.8c-3.8 0-6.2-4.3-4.3-7.6L27.7 9.6C28.6 8 30.2 7 32 7z',
    ),
  );
  ctx.fillStyle = stroke;
  ctx.fill(new Path2D('M32 19c5 6.9 7.9 11.3 7.9 15.2a7.9 7.9 0 0 1-15.8 0c0-3.9 2.9-8.3 7.9-15.2z'));
  ctx.strokeStyle = '#C4A2D5';
  ctx.lineWidth = 3.2;
  ctx.stroke(new Path2D('M23.5 41.5c4.6 3 12 3.2 17.9-1.6'));
  ctx.restore();
}
/** The side of the trailer: brand band, mark, Arabic wordmark, and the degrees it is kept at when it is a cooled one. */
export function trailerLivery(degrees?: number) {
  const W = 2048,
    H = 400;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FBFAF7';
  ctx.fillRect(0, 0, W, H);
  // corrugation hint
  ctx.fillStyle = 'rgba(63,19,55,0.035)';
  for (let x = 0; x < W; x += 34) ctx.fillRect(x, 0, 2, H);
  // swoosh band
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#3F1337');
  g.addColorStop(0.7, '#5A2652');
  g.addColorStop(1, '#3F1337');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.74);
  ctx.bezierCurveTo(W * 0.3, H * 0.6, W * 0.6, H * 0.98, W, H * 0.7);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#C4A2D5';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.69);
  ctx.bezierCurveTo(W * 0.3, H * 0.55, W * 0.6, H * 0.93, W, H * 0.65);
  ctx.stroke();
  ctx.strokeStyle = '#E0A645';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.655);
  ctx.bezierCurveTo(W * 0.3, H * 0.515, W * 0.6, H * 0.895, W, H * 0.615);
  ctx.stroke();
  // brand block (right side when read in Arabic)
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  drawMark(ctx, W - 180, 142, 3.3, '#3F1337');
  ctx.font = '700 146px "IBM Plex Sans Arabic", Tahoma, sans-serif';
  ctx.fillStyle = '#3F1337';
  ctx.fillText('حلاوة', W - 310, 178);
  const w1 = ctx.measureText('حلاوة ').width;
  ctx.fillStyle = '#A273BB';
  ctx.fillText('النكهة', W - 310 - w1, 178);
  ctx.font = '600 44px "IBM Plex Sans Arabic", Tahoma, sans-serif';
  ctx.fillStyle = '#4F4555';
  ctx.fillText('استيراد وتوزيع المواد الغذائية', W - 314, 238);
  // cold chain badge (left side)
  ctx.textAlign = 'center';
  if (degrees !== undefined) {
    roundRect(ctx, 90, 70, 330, 120, 60);
    ctx.fillStyle = '#F1ECFB';
    ctx.fill();
    ctx.font = '700 54px "IBM Plex Sans Arabic", Tahoma, sans-serif';
    ctx.fillStyle = '#3F1337';
    ctx.fillText(`❄ ${degrees}°م`, 255, 140);
    ctx.font = '500 26px "IBM Plex Sans Arabic", Tahoma, sans-serif';
    ctx.fillStyle = '#6C3FC5';
    ctx.fillText('نقل مبرّد', 255, 176);
  }
  ctx.font = '500 30px "IBM Plex Sans Arabic", Tahoma, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('الرياض · حلب · دمشق', W * 0.5, H - 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
export function cartonTexture(color: string, color2: string) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#C9A57A';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(80,50,20,0.35)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 128; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
  }
  for (let x = 0; x <= 128; x += 43) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.fillRect(6, 6, 30, 20);
  ctx.fillStyle = color2;
  ctx.fillRect(49, 38, 30, 20);
  ctx.fillStyle = color;
  ctx.fillRect(92, 70, 30, 20);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
