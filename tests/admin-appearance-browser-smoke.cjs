const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const tailwindFixture = process.env.ADPEL_TEST_TAILWIND;
// CI uses a minimal offline utility fixture; optional local CDN bundle exercises
// the complete production cascade. No request to Supabase or other services.
const utilityFixture = '<style>*{box-sizing:border-box}.hidden{display:none}.grid{display:grid}.flex{display:flex}.inline-flex{display:inline-flex}.flex-col{flex-direction:column}.items-center{align-items:center}.w-full{width:100%}.gap-2{gap:.5rem}.gap-4{gap:1rem}.p-4{padding:1rem}.bg-white{background:white}.bg-amber-50\\/70{background:#fffbeb}.bg-gray-200{background:#e5e7eb}.text-white{color:white}.bg-yellow-600{background:#ca8a04}.text-amber-700{color:#b45309}button,input,textarea{font:inherit}</style>';
const html = read('admin.html')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag => tailwindFixture && (tag.includes('src="https://cdn.tailwindcss.com"') || tag.includes('tailwind.config =')) ? tag : '')
  .replace(/<link\b[^>]*>/gi,tag => {
    const href = tag.match(/href="([^"]+)"/)?.[1];
    return href && !href.startsWith('http') && href.endsWith('.css') ? '<style>'+read(href)+'</style>' : '';
  }).replace('<head>','<head>'+(!tailwindFixture?utilityFixture:''));
const luminance = color => color.match(/[\d.]+/g).slice(0,3).map(x=>Number(x)/255).reduce((sum,x,i)=>sum+(x<=.04045?x/12.92:((x+.055)/1.055)**2.4)*[.2126,.7152,.0722][i],0);
function ratio(fg,bg) {
  const [lo,hi]=[luminance(fg),luminance(bg)].sort((a,b)=>a-b);
  return (hi+.05)/(lo+.05);
}
async function contrast(page,target,surface=target,pseudo=null) {
  const [fg,bg] = await page.evaluate(({target,surface,pseudo})=>{
    const element=document.querySelector(surface);
    const style=getComputedStyle(element);
    const bg=style.backgroundColor;
    // Transparent card gradients in admin use a navy base (#0f172a).
    return [getComputedStyle(document.querySelector(target),pseudo).color, bg==='rgba(0, 0, 0, 0)'?'rgb(15, 23, 42)':bg];
  },{target,surface,pseudo});
  assert.ok(ratio(fg,bg)>=4.5,`${target}: ${fg} / ${bg} = ${ratio(fg,bg).toFixed(2)}`);
}
async function show(page,id,form) {
  await page.evaluate(({id,form})=>{
    document.getElementById('admin-app').classList.remove('hidden');
    document.getElementById('admin-load-status').textContent='';
    document.querySelectorAll('[id^="admin-view-"]').forEach(el=>el.classList.toggle('hidden',el.id!==id));
    if(form)document.getElementById(form).classList.remove('hidden');
  },{id,form});
}
async function checkbox(page,id) {
  const size=await page.locator(id).evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,min:getComputedStyle(el).minHeight}));
  assert.ok(size.width>=18&&size.width<=24&&size.height>=18&&size.height<=24, id+' '+JSON.stringify(size));
}
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.ADPEL_CHROMIUM_EXECUTABLE?{executablePath:process.env.ADPEL_CHROMIUM_EXECUTABLE}:{})});
  try {
    for(const width of [320,390,768,1280]) {
      const page=await browser.newPage({viewport:{width,height:900}, hasTouch:width<640,isMobile:width<640,reducedMotion:'reduce'});
      await page.route('**/*',route=>tailwindFixture&&new URL(route.request().url()).hostname==='cdn.tailwindcss.com' ? route.fulfill({contentType:'application/javascript',body:fs.readFileSync(tailwindFixture,'utf8')}) : route.abort());
      await page.setContent(html);
      await page.addScriptTag({content:'function escapeHtml(s){return String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll(\'"\',"&quot;");}\n'+read('admin/crud-courses.js')});
      await show(page,'admin-view-courses');
      await page.evaluate(()=>showCourseForm());
      if(tailwindFixture) await page.waitForFunction(()=>getComputedStyle(document.querySelector('#course-form .grid')).display==='grid');
      assert.equal(await page.locator('#course-form-container').isVisible(),true);
      if(width>=768) {
        const sidebar=await page.locator('#sidebar').boundingBox();
        const main=await page.locator('#admin-app > main').boundingBox();
        assert.ok(sidebar&&main&&main.x>=sidebar.x+sidebar.width-1,'Menu lateral sobrepõe conteúdo em '+width+'px');
        assert.equal(await page.locator('#admin-app > header').isVisible(),false);
      }
      assert.equal(await page.locator('#course-form-title').evaluate(el=>document.activeElement===el),true);
      await contrast(page,'.admin-course-pricing .text-gray-800','.admin-course-pricing');
      await contrast(page,'.admin-course-pricing .text-gray-500','.admin-course-pricing');
      await contrast(page,'#course-paid + span','.admin-course-pricing');
      await contrast(page,'#course-duration','#course-duration','::placeholder');
      await contrast(page,'#course-category');
      await contrast(page,'#course-form button[type="submit"]');
      await checkbox(page,'#course-paid');
      await checkbox(page,'#course-featured');
      await checkbox(page,'#course-published');
      assert.equal(await page.locator('#course-price-fields').isVisible(),false);
      await page.locator('#course-paid').check();
      assert.equal(await page.locator('#course-price-fields').isVisible(),true);
      assert.equal(await page.locator('#course-price').evaluate(el=>el.required),true);
      await contrast(page,'#course-price','#course-price','::placeholder');
      if(process.env.ADPEL_ADMIN_SCREENSHOT_DIR && [390,1280].includes(width)) await page.screenshot({path:path.join(process.env.ADPEL_ADMIN_SCREENSHOT_DIR,'admin-course-'+width+'.png')});
      await page.locator('.admin-add-lesson').click();
      assert.equal(await page.locator('.admin-lesson-row').count(),1);
      assert.equal(await page.locator('.admin-lesson-row input').first().evaluate(el=>document.activeElement===el),true);
      await contrast(page,'.admin-lesson-row input','.admin-lesson-row input','::placeholder');
      const row=await page.locator('.admin-lesson-row').boundingBox();
      for(const control of await page.locator('.admin-lesson-row input,.admin-lesson-row button').all()){
        const box=await control.boundingBox(); assert.ok(box.x>=row.x-1&&box.x+box.width<=row.x+row.width+1,'Aula excede a linha em '+width);
      }
      await page.locator('.admin-lesson-row button').click();
      assert.equal(await page.locator('.admin-lesson-row').count(),0);
      await page.evaluate(()=>{
        window.encodeInlineJson=item=>encodeURIComponent(JSON.stringify(item));
        window.coursesData=[{id:'fixture',title:'Curso de teste',category:'Teologia',is_paid:true,price_cents:4990,is_featured:true,is_published:false}];
        renderAdminCourses();
      });
      await contrast(page,'#admin-courses-list .bg-amber-100');
      await contrast(page,'#admin-courses-list .bg-gray-200');
      await contrast(page,'#admin-courses-list .bg-adpel-100');
      await page.evaluate(()=>showCourseForm({id:'fixture',title:'Curso existente',is_paid:true,price_cents:4990,lessons:[{title:'Aula existente',url:'https://example.invalid/aula'}]}));
      assert.equal(await page.locator('#course-title').inputValue(),'Curso existente');
      assert.equal(await page.locator('.admin-lesson-row').count(),1);
      assert.equal(await page.locator('#course-form-title').evaluate(el=>document.activeElement===el),true);
      await show(page,'admin-view-library','library-form-container');
      await checkbox(page,'#library-featured');await checkbox(page,'#library-published');
      await contrast(page,'#library-file');
      await show(page,'admin-view-agenda','agenda-form-container');
      await checkbox(page,'#agenda-published');await checkbox(page,'#agenda-active');await checkbox(page,'#agenda-featured');
      await page.locator('#agenda-published').uncheck();
      assert.equal(await page.locator('#agenda-published').isChecked(),false);
      await page.locator('#agenda-published').check();
      await page.locator('#agenda-active').uncheck();
      await page.locator('#agenda-active').check();
      await page.locator('#agenda-featured').check();
      assert.equal(await page.locator('#agenda-featured').isChecked(),true);
      await page.locator('#agenda-featured').uncheck();
      await show(page,'admin-view-cofres','cofre-form-container');
      await checkbox(page,'#cofre-active');
      await show(page,'admin-view-app-updates','app-update-form-container');
      await checkbox(page,'#app-update-active');
      await show(page,'admin-view-notifications');
      if(await page.locator('#notification-form input:not([type="hidden"])').count()) {
        const id=await page.locator('#notification-form input:not([type="hidden"])').first().getAttribute('id');
        if(id) await contrast(page,'#'+id);
      }
      await show(page,'admin-view-church','member-form-container');
      await page.locator('#member-export-modal').evaluate(el=>el.classList.remove('hidden'));
      await contrast(page,'#member-export-modal h3','#member-export-modal > div');
      await page.close();
      console.log('Admin: formulários e contraste aprovados em '+width+'px');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
