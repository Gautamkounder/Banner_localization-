export interface SampleBannerAsset {
  dataUrl: string;
  width: number;
  height: number;
  fileName: string;
  suggestedBrands: string[];
}

export function createSampleBannerAsset(): SampleBannerAsset {
  const width = 1200;
  const height = 628;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for sample banner.');
  }

  // Deep slate-to-navy studio backdrop
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0F172A');
  bg.addColorStop(0.55, '#1E293B');
  bg.addColorStop(1, '#1E3A5F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle geometric accent graphic on the right side
  ctx.save();
  const glow = ctx.createRadialGradient(930, 314, 30, 930, 314, 290);
  glow.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
  glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(600, 0, 600, height);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(940, 314, 195, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(940, 314, 130, 0, Math.PI * 2);
  ctx.stroke();

  // Minimalist mountain/pack emblem on the right
  ctx.fillStyle = '#38BDF8';
  ctx.beginPath();
  ctx.moveTo(855, 385);
  ctx.lineTo(920, 250);
  ctx.lineTo(968, 325);
  ctx.lineTo(1000, 275);
  ctx.lineTo(1045, 385);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Logo wordmark (top-left)
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 28px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('NORTHSTAR', 72, 62);

  // Headline
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 66px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Winter Gear', 72, 168);
  ctx.fillText('Clearance Event', 72, 244);

  // Body copy
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 26px "DM Sans", Arial, sans-serif';
  ctx.fillText('Save 35% on alpine packs & shells', 72, 356);
  ctx.fillText('through Sunday at midnight.', 72, 394);

  // CTA button container
  ctx.fillStyle = '#2563EB';
  ctx.beginPath();
  ctx.roundRect(72, 476, 260, 68, 10);
  ctx.fill();

  // CTA label
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px "DM Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Shop Collection', 202, 510);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width,
    height,
    fileName: 'northstar-winter-banner.png',
    suggestedBrands: ['NORTHSTAR'],
  };
}
