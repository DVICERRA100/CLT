/** User footprint constraints only. No physical geometry or engineering inputs. */
export const defaultEfficiencyIntent=Object.freeze({fixedLength:false,fixedWidth:false,
  minFootprintAreaIn2:null,desiredFootprintAreaIn2:null,maxDimensionChangeIn:24});

export function validateEfficiencyIntent(intent) {
  const fields=Object.keys(defaultEfficiencyIntent),allowed=[...fields,'supportPreference'];
  if(!intent||typeof intent!=='object'||Array.isArray(intent)||
    Object.keys(intent).some(key=>!allowed.includes(key))||
    fields.filter(key=>key!=='desiredFootprintAreaIn2').some(key=>!Object.hasOwn(intent,key)))
    throw Error('Footprint intent: unsupported or missing fields');
  for(const key of ['fixedLength','fixedWidth'])if(typeof intent[key]!=='boolean')
    throw Error(`${key}: provide an explicit boolean`);
  for(const key of ['minFootprintAreaIn2','desiredFootprintAreaIn2']) {
    const value=Object.hasOwn(intent,key)?intent[key]:null;
    if(value!==null&&(typeof value!=='number'||!Number.isFinite(value)||value<=0))
      throw Error(`${key}: provide a positive finite area in square inches or null`);
  }
  const change=intent.maxDimensionChangeIn;
  if(typeof change!=='number'||!Number.isFinite(change)||change<0||change>1200)
    throw Error('maxDimensionChangeIn: provide a finite number from 0 to 1200 inches; zero keeps exact dimensions');
  if(Object.hasOwn(intent,'supportPreference')&&!['balanced','open_rooms'].includes(intent.supportPreference))
    throw Error('supportPreference: select balanced or open_rooms');
  return {fixedLength:intent.fixedLength,fixedWidth:intent.fixedWidth,
    minFootprintAreaIn2:intent.minFootprintAreaIn2,desiredFootprintAreaIn2:intent.desiredFootprintAreaIn2??null,
    maxDimensionChangeIn:change};
}
