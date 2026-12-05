import {test,expect} from '@playwright/test';
test('Studio initializes, selects a material, changes effects and opens Render',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('/');
 await expect(page.locator('#status')).toContainText('Studio material',{timeout:30000});
 await page.locator('#category').selectOption('AUTOMOTIVE');
 await expect(page.locator('.material-tile').first()).toBeVisible();
 await page.locator('#material').selectOption({label:'AUTOMOTIVE / CANDY RED'});
 await expect(page.locator('#status')).toContainText('CANDY RED');
 await page.locator('#effect').selectOption('ao');
 await page.locator('#effect').selectOption('ssr');
 await page.locator('#effect').selectOption('none');
 await page.locator('#send-render').click();
 try{await expect(page).toHaveURL(/pathtrace/,{timeout:30000});}catch(e){console.log('Studio transfer status:',await page.locator('#status').textContent());throw e;}
 await expect(page.locator('#status')).not.toContainText('Initializing WebGPU',{timeout:30000});
 expect(errors).toEqual([]);
 // Software GPU can lack native WebGPU: report that honestly rather than fail raster build.
 const status=await page.locator('#status').textContent();
 console.log('Render status:',status);
 expect(status).toMatch(/Studio scene transferred|WebGPU adapter unavailable|Native WebGPU backend required/);
});
