/** Honest snapshot fixture — a drawing of the mock site, not a cross-origin capture. */
export function mockSiteSnapshotSvg(width = 390, height = 844): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 390 844">
    <rect width="390" height="844" fill="#f4efe6"/>
    <rect width="390" height="160" fill="#1b3a2f"/>
    <text x="24" y="48" fill="#f4efe6" font-family="ui-sans-serif,system-ui,sans-serif" font-size="11" letter-spacing="4">SELF-HOSTED</text>
    <text x="24" y="96" fill="#f4efe6" font-family="Iwanami,Songti TC,serif" font-size="32">青田市集</text>
    <text x="24" y="128" fill="#f4efe6" font-family="ui-sans-serif,system-ui,sans-serif" font-size="13" opacity="0.82">場次看板 · Snapshot 截圖</text>
    <rect x="20" y="184" width="350" height="120" rx="4" fill="#fffdf8" stroke="#d9d2c6"/>
    <text x="36" y="220" fill="#17241e" font-family="Iwanami,Songti TC,serif" font-size="18">目前模式</text>
    <text x="36" y="252" fill="#6a746e" font-family="ui-sans-serif,system-ui,sans-serif" font-size="13">這是上傳的截圖，不是 iframe。</text>
    <text x="36" y="276" fill="#6a746e" font-family="ui-sans-serif,system-ui,sans-serif" font-size="13">可在畫布上標註、框選、測量與配色。</text>
    <rect x="20" y="320" width="350" height="150" rx="4" fill="#fffdf8" stroke="#d9d2c6"/>
    <text x="36" y="356" fill="#17241e" font-family="Iwanami,Songti TC,serif" font-size="18">今日場次</text>
    <text x="48" y="392" fill="#6a746e" font-family="ui-sans-serif,system-ui,sans-serif" font-size="13">14:00 海報檢視</text>
    <text x="48" y="416" fill="#6a746e" font-family="ui-sans-serif,system-ui,sans-serif" font-size="13">16:30 品牌色對稿</text>
    <text x="48" y="440" fill="#6a746e" font-family="ui-sans-serif,system-ui,sans-serif" font-size="13">19:00 閉幕短講</text>
    <rect x="20" y="486" width="350" height="96" rx="4" fill="#fffdf8" stroke="#d9d2c6"/>
    <text x="36" y="522" fill="#17241e" font-family="Iwanami,Songti TC,serif" font-size="18">公開 token</text>
    <rect x="36" y="540" width="44" height="44" rx="4" fill="#1b3a2f"/>
    <rect x="88" y="540" width="44" height="44" rx="4" fill="#c4a574"/>
    <rect x="140" y="540" width="44" height="44" rx="4" fill="#f4efe6" stroke="#d9d2c6"/>
    <rect x="192" y="540" width="44" height="44" rx="4" fill="#17241e"/>
    <text x="24" y="820" fill="#6a746e" font-family="ui-sans-serif,system-ui,sans-serif" font-size="12">Folio Snapshot · 非跨來源擷取</text>
  </svg>`;
}

export function mockSiteSnapshotDataUrl(width = 390, height = 844): string {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#f4efe6";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#1b3a2f";
      ctx.fillRect(0, 0, width, Math.round(height * 0.19));
      ctx.fillStyle = "#f4efe6";
      ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText("SELF-HOSTED", 24, 48);
      ctx.font = "32px Iwanami, 'Songti TC', serif";
      ctx.fillText("青田市集", 24, 96);
      ctx.font = "13px ui-sans-serif, system-ui, sans-serif";
      ctx.fillStyle = "rgba(244,239,230,0.82)";
      ctx.fillText("場次看板 · Snapshot 截圖", 24, 128);
      ctx.fillStyle = "#fffdf8";
      ctx.strokeStyle = "#d9d2c6";
      ctx.lineWidth = 1;
      roundRect(ctx, 20, 184, 350, 120, 4);
      ctx.fillStyle = "#17241e";
      ctx.font = "18px Iwanami, 'Songti TC', serif";
      ctx.fillText("目前模式", 36, 220);
      ctx.fillStyle = "#6a746e";
      ctx.font = "13px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText("這是上傳的截圖，不是 iframe。", 36, 252);
      ctx.fillText("可在畫布上標註、框選、測量與配色。", 36, 276);
      ctx.fillStyle = "#fffdf8";
      roundRect(ctx, 20, 320, 350, 150, 4);
      ctx.fillStyle = "#17241e";
      ctx.font = "18px Iwanami, 'Songti TC', serif";
      ctx.fillText("今日場次", 36, 356);
      ctx.fillStyle = "#6a746e";
      ctx.font = "13px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText("14:00 海報檢視", 48, 392);
      ctx.fillText("16:30 品牌色對稿", 48, 416);
      ctx.fillText("19:00 閉幕短講", 48, 440);
      ctx.fillStyle = "#1b3a2f";
      ctx.fillRect(36, 540, 44, 44);
      ctx.fillStyle = "#c4a574";
      ctx.fillRect(88, 540, 44, 44);
      ctx.fillStyle = "#17241e";
      ctx.fillRect(192, 540, 44, 44);
      ctx.fillStyle = "#6a746e";
      ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText("Folio Snapshot · 非跨來源擷取", 24, height - 24);
      return canvas.toDataURL("image/png");
    }
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(mockSiteSnapshotSvg(width, height))}`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.stroke();
}

export const MOCK_SITE_COLORS = ["#1b3a2f", "#c4a574", "#f4efe6", "#17241e"];
