// Architectural input is decimal/fractional text; canonical values remain inches.
// Exact rational parsing avoids intermediate feet/inches rounding. Formatting
// decomposes the Number's shortest round-trip decimal, not a rounded fraction.
const FRACTIONS={'¼':'1/4','½':'1/2','¾':'3/4','⅐':'1/7','⅑':'1/9','⅒':'1/10','⅓':'1/3','⅔':'2/3','⅕':'1/5','⅖':'2/5','⅗':'3/5','⅘':'4/5','⅙':'1/6','⅚':'5/6','⅛':'1/8','⅜':'3/8','⅝':'5/8','⅞':'7/8'};
const HINT='Use feet and inches, e.g. 30\' 6 1/2", 30 ft 6 in, or 366 in. Bare numbers mean feet.';
const fail=reason=>{throw new Error(`${reason}. ${HINT}`);};
const pow10=n=>10n**BigInt(n);

function decimalText(number){
  const text=number.toString();if(!/[eE]/.test(text))return text;
  const [coefficient,exponentText]=text.toLowerCase().split('e'),exponent=Number(exponentText),[whole,fraction='']=coefficient.split('.'),digits=whole+fraction,point=whole.length+exponent;
  if(point<=0)return `0.${'0'.repeat(-point)}${digits}`;
  if(point>=digits.length)return digits+'0'.repeat(point-digits.length);
  return `${digits.slice(0,point)}.${digits.slice(point)}`;
}

function decimalRational(text){
  if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text))fail('Malformed number');
  const [whole,fraction='']=text.split('.');return {n:BigInt((whole||'0')+fraction),d:pow10(fraction.length),scale:fraction.length};
}

function numericRational(text){
  text=text.trim().replace(/⁄/g,'/').replace(/[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g,(character,index,all)=>`${index&&/\d/.test(all[index-1])?' ':''}${FRACTIONS[character]}`);
  let match=text.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if(match){const whole=BigInt(match[1]),numerator=BigInt(match[2]),denominator=BigInt(match[3]);if(!denominator)fail('Fraction denominator cannot be zero');if(numerator>=denominator)fail('Use a proper fraction after the whole number');return {n:whole*denominator+numerator,d:denominator};}
  match=text.match(/^(\d+)\s*\/\s*(\d+)$/);
  if(match){const n=BigInt(match[1]),d=BigInt(match[2]);if(!d)fail('Fraction denominator cannot be zero');return {n,d};}
  return decimalRational(text);
}

function sum(a,b){return {n:a.n*b.d+b.n*a.d,d:a.d*b.d};}

// Correctly round a positive rational to binary64, including subnormals and
// large numerators/denominators. Number(n)/Number(d) can overflow or round twice.
function rationalNumber({n,d}){
  if(!n)return 0;
  let exponent=n.toString(2).length-d.toString(2).length;
  if(exponent>=0){if(n<(d<<BigInt(exponent)))exponent--;}
  else if((n<<BigInt(-exponent))<d)exponent--;
  if(exponent>1023)fail('Dimension is outside the finite numeric range');
  const shift=exponent>=-1022?52-exponent:1074;
  const numerator=shift>=0?n<<BigInt(shift):n,denominator=shift>=0?d:d<<BigInt(-shift);
  let significand=numerator/denominator;const remainder=numerator%denominator;
  if(remainder*2n>denominator||remainder*2n===denominator&&significand%2n)significand++;
  const result=Number(significand)*(exponent>=-1022?2**(exponent-52):Number.MIN_VALUE);
  if(!Number.isFinite(result))fail('Dimension is outside the finite numeric range');return result;
}

export function parseArchitectural(text,{bareUnit='feet'}={}){
  if(!['feet','inches'].includes(bareUnit))throw new Error('bareUnit must be feet or inches');
  if(typeof text!=='string')fail('Enter a dimension as text');
  text=text.trim().replace(/[′’‘]/g,"'").replace(/[″“”]/g,'"').replace(/−/g,'-');
  if(!text)fail('Enter a dimension');
  let negative=false;
  if(/^[+-]/.test(text)){negative=text[0]==='-';text=text.slice(1).trim();}
  if(!text||/[+-]/.test(text))fail('Use one sign at the start of the dimension');
  let rational,match=text.match(/^(.+?)\s*(?:feet|foot|ft|')\s*(.*?)$/i);
  if(match){
    const feet=numericRational(match[1]),tail=match[2].trim(),inches=tail?numericRational(tail.replace(/\s*(?:inches|inch|in|")\s*$/i,'')):{n:0n,d:1n};
    rational=sum({n:feet.n*12n,d:feet.d},inches);
  }else{
    match=text.match(/^(.+?)\s*(?:inches|inch|in|")\s*$/i);
    const value=numericRational(match?match[1]:text);rational=match||bareUnit==='inches'?value:{n:value.n*12n,d:value.d};
  }
  const result=rationalNumber(rational);return negative?-result:result;
}

function finiteInches(inches){if(typeof inches!=='number'||!Number.isFinite(inches))throw new Error('Dimension must be a finite number of inches');}
function precisionCheck(precision){if(precision!==undefined&&(!Number.isInteger(precision)||precision<0||precision>15))throw new Error('Precision must be an integer from 0 to 15');}
function decimalString(n,scale){
  if(!scale)return n.toString();
  const digits=n.toString().padStart(scale+1,'0'),split=digits.length-scale;
  return `${digits.slice(0,split)}.${digits.slice(split)}`.replace(/0+$/,'').replace(/\.$/,'');
}
function components(inches,precision){
  finiteInches(inches);precisionCheck(precision);
  let {n,d,scale}=decimalRational(decimalText(Math.abs(inches)));
  if(precision!==undefined&&scale>precision){
    const factor=pow10(scale-precision),quotient=n/factor,remainder=n%factor;n=quotient+(remainder*2n>=factor?1n:0n);scale=precision;d=pow10(scale);
  }
  const feet=n/(12n*d),remainder=n-feet*12n*d;
  return {negative:inches<0||Object.is(inches,-0),feet:feet.toString(),inches:decimalString(remainder,scale)};
}

export function formatArchitecturalInput(inches){
  const part=components(inches);return `${part.negative?'-':''}${part.feet}' ${part.inches}"`;
}

export function formatArchitectural(inches,{signed=false,precision}={}){
  const part=components(inches,precision);return `${part.negative?'−':signed?'+':''}${part.feet}′ ${part.inches}″`;
}

// Feet and inches to the nearest eighth, with fraction glyphs: 10′ 10⅝″. For people, not for exact entry.
const EIGHTHS=['','⅛','¼','⅜','½','⅝','¾','⅞'];
export function formatFeetInches(inches){
  if(!Number.isFinite(inches))return '—';
  const e=Math.round(Math.abs(inches)*8),feet=Math.floor(e/96),rest=e-feet*96;
  return `${inches<0&&e?'−':''}${feet}′ ${Math.floor(rest/8)}${EIGHTHS[rest%8]}″`;
}

export function parseInches(text){return parseArchitectural(text,{bareUnit:'inches'});}

export function formatInches(inches,{signed=false,precision}={}){
  finiteInches(inches);precisionCheck(precision);
  let {n,scale}=decimalRational(decimalText(Math.abs(inches)));
  if(precision!==undefined&&scale>precision){const factor=pow10(scale-precision);n=n/factor+(n%factor*2n>=factor?1n:0n);scale=precision;}
  return `${inches<0||Object.is(inches,-0)?'−':signed?'+':''}${decimalString(n,scale)}″`;
}

export const architecturalInputHint='Bare numbers mean feet. Examples: 30\' 6", 30 ft 6 in, 30.5 ft, or 366 in.';
