import assert from 'node:assert/strict';

// Every legacy harness starts with a clean isolated context and intentionally
// enters the workbench through the same real control available to users.
export async function enterAdvancedControls(page) {
  const toggle=page.locator('#advancedToggle');
  await toggle.waitFor({state:'visible'});
  await toggle.click();
  const pressed=await toggle.getAttribute('aria-pressed');
  const expanded=await toggle.getAttribute('aria-expanded');
  if(pressed!==null)assert.equal(pressed,'true','Advanced controls are active');
  if(expanded!==null)assert.equal(expanded,'true','Advanced controls are expanded');
}

// Guided downloads may carry validated intent/design metadata. The physical
// hook stays canonical, so compare every other root field and every state value.
export function assertDesignPhysicalEqual(actualText,expectedText) {
  const actual=typeof actualText==='string'?JSON.parse(actualText):structuredClone(actualText);
  const expected=typeof expectedText==='string'?JSON.parse(expectedText):structuredClone(expectedText);
  delete actual.intent;delete actual.design;delete expected.intent;delete expected.design;
  assert.deepEqual(actual,expected,'Downloaded design preserves all physical and source fields');
}

// Ordinary selection titles retain exact physical identifiers in an actual
// expandable disclosure. Verify the picked model ID and open that disclosure.
export async function assertSelectedPiece(page,id,selector='#selected') {
  assert.equal(await page.evaluate(()=>window.shellStudy.view.selectedId),id,'Actual selection matches the physical piece');
  const root=page.locator(selector),summary=root.locator('summary').filter({hasText:/^Technical identifiers$/});
  if(await summary.count()){
    const details=summary.locator('xpath=..');
    if(await details.getAttribute('open')===null)await summary.click();
  }
  assert.ok((await root.innerText()).includes(id),'Exact selected piece ID remains inspectable in technical details');
}
