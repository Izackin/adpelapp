const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
// Use the real app markup, inline styles and local stylesheets in production order.
// No scripts, external network, authentication, or payment operations.
const html = read('index.html')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<link\b[^>]*>/gi, tag => {
    const href = tag.match(/href="([^"]+)"/)?.[1];
    return href && !href.startsWith('http') && /\.css(?:\?|$)/.test(href)
      ? '<style>' + read(href.split('?')[0]) + '</style>' : '';
  })
  .replace('<head>', '<head><style>*{box-sizing:border-box}.hidden{display:none}button,input,textarea{font:inherit}</style>');

const luminance = color => {
  const channels = color.match(/[\d.]+/g).slice(0, 3).map(x => Number(x) / 255);
  return channels.reduce((sum, x, i) => sum + (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i], 0);
};
const contrast = (a,b) => {
  const [lo,hi] = [luminance(a),luminance(b)].sort((x,y)=>x-y);
  return (hi+.05)/(lo+.05);
};

async function check(page, selector, surface, pseudo = null) {
  const [fg,bg] = await page.evaluate(({selector,surface,pseudo}) => [
    getComputedStyle(document.querySelector(selector), pseudo).color,
    getComputedStyle(document.querySelector(surface)).backgroundColor
  ], {selector,surface,pseudo});
  assert.ok(contrast(fg,bg) >= 4.5, `${selector} ${pseudo || ''}: ${fg} on ${bg} = ${contrast(fg,bg).toFixed(2)}`);
}
async function show(page,id) {
  await page.evaluate(id => {
    const modal = document.getElementById('oferta-modal');
    modal.classList.remove('hidden');
    modal.querySelectorAll('.offering-step').forEach(el => el.classList.toggle('hidden',el.id !== id));
  },id);
}

(async () => {
  const browser = await chromium.launch({headless:true, ...(process.env.ADPEL_CHROMIUM_EXECUTABLE ? {executablePath:process.env.ADPEL_CHROMIUM_EXECUTABLE} : {})});
  try {
    for (const width of [320,390,768,1280]) {
      const page = await browser.newPage({viewport:{width,height:850}, hasTouch:width < 640, isMobile:width < 640});
      await page.route('**/*', route => route.abort());
      await page.setContent(html);
      await page.locator('#cofres').evaluate(el=>el.classList.remove('hidden'));
      await page.locator('#cofres-list').evaluate(el=>{
        el.innerHTML = '<article class="offering-goal-card"><div class="offering-goal-content"><div class="offering-goal-title"><h3>Objetivo de teste</h3></div><p class="offering-goal-desc">Descrição de teste</p><div class="offering-personal"><span>Suas ofertas no histórico disponível</span><strong>R$ 10,00</strong><button class="offering-text-button">Ver minhas ofertas</button></div><button class="offering-primary">Contribuir</button></div></article>';
      });
      await check(page,'.offering-goal-title h3','.offering-goal-card');
      await check(page,'.offering-goal-desc','.offering-goal-card');
      await check(page,'.offering-text-button','.offering-personal');
      await check(page,'#cofres-list .offering-primary','#cofres-list .offering-primary');
      await show(page,'oferta-etapa-tipo');
      for (const sel of ['.offering-choice:first-of-type','.offering-choice:last-of-type']) {
        await check(page,sel+' strong',sel);
        await check(page,sel+' small',sel);
        if (width >= 640) {
          await page.locator(sel).hover();
          await check(page,sel+' strong',sel);
          await check(page,sel+' small',sel);
        }
      }
      await show(page,'oferta-etapa-cofres');
      await page.locator('#oferta-cofres-lista').evaluate(el => {
        el.innerHTML = '<button class="offering-goal-choice"><span><strong>Objetivo de teste</strong><small>Progresso ainda não disponível</small></span><i></i></button><button class="offering-goal-choice" disabled><span><strong>Objetivo concluído</strong><small>Meta alcançada</small></span><i></i></button>';
      });
      for (const sel of ['.offering-goal-choice:first-child','.offering-goal-choice:last-child']) {
        await check(page,sel+' strong',sel);
        await check(page,sel+' small',sel);
      }
      if(width >= 640) {
        await page.locator('.offering-goal-choice:first-child').hover();
        await check(page,'.offering-goal-choice:first-child small','.offering-goal-choice:first-child');
      }
      await show(page,'oferta-etapa-valor');
      const amount = '.oferta-valor-btn:first-child';
      await check(page,amount,amount);
      const normal = await page.locator(amount).evaluate(el=>getComputedStyle(el).backgroundColor);
      await page.locator(amount).evaluate(el=>el.setAttribute('aria-pressed','true'));
      if(width >= 640) await page.locator(amount).hover();
      await check(page,amount,amount);
      assert.notEqual(await page.locator(amount).evaluate(el=>getComputedStyle(el).backgroundColor),normal);
      await check(page,'#oferta-personalizado','#oferta-personalizado','::placeholder');
      await check(page,'#oferta-personalizado','#oferta-personalizado');
      await check(page,'#oferta-pagar-btn','#oferta-pagar-btn');
      assert.equal(await page.locator('#oferta-valor-selecionado').isVisible(),false);
      await show(page,'oferta-pix-container');
      await check(page,'#pix-codigo','#pix-codigo');
      await check(page,'.offering-check span','.offering-confirm-panel');
      await check(page,'#oferta-confirm-btn','#oferta-confirm-btn');
      await show(page,'oferta-sucesso');
      await check(page,'#oferta-sucesso .offering-primary','#oferta-sucesso .offering-primary');
      const bounds = await page.locator('.offering-modal-dialog').boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x+bounds.width <= width+1);
      await page.close();
      console.log('Contraste das ofertas aprovado em '+width+'px');
    }
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
