import test from 'node:test';
import assert from 'node:assert/strict';
import {beamChecks,sizeBeam,maxBeamSpan,sizePost,postUtilization} from './beam-sizing.mjs';

test('beam checks match a hand calculation: 5⅛ × 12 glulam over 10 ft under 500 lb/ft',()=>{
  // w = (500 + self 14.95) / 12 = 42.91 lb/in; M = wL²/8 = 77,240 lb·in; S = 123 in³; fb = 628 psi of 2400.
  const c=beamChecks({widthIn:5.125,depthIn:12,spanIn:120,totalPlf:500,livePlf:0,kind:'floor'});
  assert.ok(Math.abs(c.bending-628/2400)<.005,String(c.bending));assert.equal(c.ok,true);
  // V = wL/2 = 2,575 lb; fv = 1.5V/A = 62.8 psi of 265.
  assert.ok(Math.abs(c.shear-62.8/265)<.005,String(c.shear));
});
test('the lightest section is chosen, deeper beams span further, and depth limits are respected',()=>{
  const short=sizeBeam({spanIn:120,totalPlf:800,livePlf:400}),long=sizeBeam({spanIn:300,totalPlf:800,livePlf:400});
  assert.ok(short.widthIn*short.depthIn<long.widthIn*long.depthIn);
  assert.equal(sizeBeam({spanIn:600,totalPlf:1500,livePlf:800,maxDepthIn:12}),null);
  assert.ok(maxBeamSpan({totalPlf:800,livePlf:400,maxDepthIn:24})>maxBeamSpan({totalPlf:800,livePlf:400,maxDepthIn:12}));
});
test('a post built into a wall is braced by it, so a thin post carries far more than the same post standing free',()=>{
  const free=postUtilization({loadLb:30000,heightIn:108,widthIn:3.5,depthIn:9.25}),braced=postUtilization({loadLb:30000,heightIn:108,widthIn:3.5,depthIn:9.25,braced:true});
  assert.ok(braced<free/2);assert.ok(sizePost({loadLb:30000,heightIn:108,widthIn:3.5,depthIn:9.25,braced:true}));
  assert.equal(sizePost({loadLb:30000,heightIn:108,widthIn:3.5,depthIn:9.25}),null);
  assert.equal(sizePost({loadLb:5000,heightIn:108}).widthIn,5.125);
});
