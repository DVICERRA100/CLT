// What a door, window or garage door looks like (the owner's choice) and the sizes that go with each look.
// A style is a look plus default size presets; it never changes how the opening is built. An opening saved without a
// style keeps today's look: single, double and fixed are exactly what the app drew before styles existed.
export const OPENING_STYLES=Object.freeze({
  door:Object.freeze({
    single:{short:'Door',label:'Single',title:'Single door',kind:'door',width:36,height:80,sill:0,widths:[30,32,36,42],heights:[80,84,96]},
    double:{short:'Double door',label:'Double',title:'Double door',kind:'double_door',width:60,height:80,sill:0,widths:[48,60,72,96],heights:[80,84,96]},
    sliding:{short:'Sliding door',label:'Sliding',title:'Sliding glass door',kind:'door',width:72,height:80,sill:0,widths:[60,72,96],heights:[80,96]},
    french:{short:'French doors',label:'French',title:'French doors',kind:'double_door',width:60,height:80,sill:0,widths:[48,60,72],heights:[80,96]},
  }),
  window:Object.freeze({
    fixed:{short:'Window',label:'Fixed',title:'Fixed window',kind:'window',width:36,height:48,sill:36,widths:[24,36,48,72],heights:[24,36,48,60]},
    casement:{short:'Casement window',label:'Casement',title:'Casement window',kind:'window',width:30,height:48,sill:36,widths:[24,30,36,48],heights:[36,48,60]},
    double_hung:{short:'Double-hung window',label:'Double-hung',title:'Double-hung window',kind:'window',width:32,height:54,sill:30,widths:[24,30,32,36,48],heights:[48,54,60,72]},
    picture:{short:'Picture window',label:'Wide picture',title:'Wide picture window',kind:'window',width:72,height:60,sill:24,widths:[60,72,96,120],heights:[48,60,72]},
  }),
  garage:Object.freeze({
    sectional:{short:'Garage door',label:'Sectional',title:'Sectional garage door',kind:'garage_door',width:108,height:84,sill:0,widths:[96,108,192],heights:[84,96]},
  }),
});
const groupOf=kind=>kind==='window'?'window':kind==='garage_door'?'garage':'door';
/** The default style of each kind: what the app drew before styles existed. */
export const DEFAULT_STYLE=Object.freeze({door:'single',double_door:'double',window:'fixed',garage_door:'sectional'});
/** The styles an opening of this kind can have, in picture-tile order. */
export const stylesFor=kind=>Object.entries(OPENING_STYLES[groupOf(kind)]).map(([id,s])=>({id,...s}));
/** Which kind each door style belongs to, so a door can move between single and double leaves by style. */
export const styleKind=(group,style)=>OPENING_STYLES[group]?.[style]?.kind??null;
/** The style an opening has: the one it was given, or today's look for its kind. */
export const openingStyle=o=>OPENING_STYLES[groupOf(o.kind)][o.style]&&OPENING_STYLES[groupOf(o.kind)][o.style].kind===o.kind?o.style:DEFAULT_STYLE[o.kind];
/** A style must belong to the opening's kind: a sliding door is a single leaf, french doors are a pair. */
export const styleFits=(kind,style)=>{const s=OPENING_STYLES[groupOf(kind)]?.[style];return Boolean(s&&s.kind===kind);};
export const styleInfo=o=>OPENING_STYLES[groupOf(o.kind)][openingStyle(o)];
export const styleName=o=>styleInfo(o).title;
/** The short name for a card's header: "Door", "Sliding door", "Picture window". */
export const styleShort=o=>styleInfo(o).short;
export const OPENING_STYLE_IDS=Object.freeze(Object.values(OPENING_STYLES).flatMap(g=>Object.keys(g)));
