import test from 'node:test';
import assert from 'node:assert/strict';
import {styled3D} from './builder-opening-draw.mjs';
const geom={along:0,lo:0,hi:36,a0:0,a1:6,z0:30,z1:78,selected:false};
const colours=items=>new Set(items.map(i=>i.color));
test('styled windows and doors take the owner\'s Look colours, and keep their own colours without one',()=>{
 const win={kind:'window',width:36,height:48},door={kind:'door',width:36,height:78};
 for(const style of ['casement','double_hung','picture','sliding']){
  const plain=colours(styled3D(win,style,{...geom,colors:null})),owned=colours(styled3D(win,style,{...geom,colors:{door:0x445566,frame:0x112233}}));
  assert.ok(owned.has(0x112233),style+' frame follows the Look');
  assert.ok(!plain.has(0x112233),style+' default has no Look colour');
 }
 const french=colours(styled3D(door,'french',{...geom,colors:{door:0x445566,frame:0x112233}}));
 assert.ok(french.has(0x445566),'French door leaves follow the door colour');
 assert.ok(!colours(styled3D(door,'french',{...geom,colors:null})).has(0x445566));
});
