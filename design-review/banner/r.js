const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:2560,height:1440}});
await p.goto('file://'+process.argv[2]);await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(500);
console.log(await p.evaluate(()=>document.fonts.check('700 300px Oswald')));
await p.screenshot({path:process.argv[3]});await b.close()})();
