// The picture tiles of a door's or window's card: the owner picks a look, the app keeps the sizes that go with it.
import {stylesFor,openingStyle,styleInfo,OPENING_STYLES} from './opening-styles.mjs';
const svg=body=>'<svg viewBox="0 0 40 26" aria-hidden="true">'+body+'</svg>';
export const openingStyleIcons={
  single:svg('<rect x="13" y="3" width="14" height="21" rx="1"/><circle cx="24" cy="14" r="1.1"/>'),
  double:svg('<rect x="7" y="3" width="13" height="21" rx="1"/><rect x="20" y="3" width="13" height="21" rx="1"/><path d="M17.5 14h.1M22.5 14h.1"/>'),
  sliding:svg('<rect x="5" y="3" width="30" height="21" rx="1"/><rect x="5" y="3" width="18" height="21" rx="1"/><path d="M26 14h7M30.5 11l3 3-3 3" class="thin"/>'),
  french:svg('<rect x="7" y="3" width="13" height="21" rx="1"/><rect x="20" y="3" width="13" height="21" rx="1"/><path d="M13.5 3v21M7 10h13M7 17h13M26.5 3v21M20 10h13M20 17h13" class="thin"/>'),
  sectional:svg('<rect x="6" y="5" width="28" height="19" rx="1"/><path d="M6 11h28M6 17h28" class="thin"/>'),
  fixed:svg('<rect x="9" y="5" width="22" height="16" rx="1"/><path d="M13 9l5-2M13 13l9-6" class="thin"/>'),
  casement:svg('<rect x="9" y="4" width="22" height="18" rx="1"/><path d="M31 4L9 13l22 9" class="thin"/>'),
  double_hung:svg('<rect x="10" y="3" width="20" height="20" rx="1"/><path d="M10 13h20"/><path d="M20 5v5M18 7l2-2 2 2" class="thin"/>'),
  picture:svg('<rect x="3" y="6" width="34" height="15" rx="1"/><path d="M11 6v15M29 6v15" class="thin"/>'),
};
/**
 * The row of style tiles for an opening: door styles (and Garage where a garage door can go) or window styles.
 * `tile` is the app's own tile button; the click is read from data-opening-style.
 */
export function openingStyleTiles(o,{garageOk=false,tile}){
  const now=openingStyle(o),window=o.kind==='window',list=window?stylesFor('window'):[...stylesFor('door'),...(garageOk||o.kind==='garage_door'?[{id:'sectional',...OPENING_STYLES.garage.sectional,label:'Garage'}]:[])];
  return '<div class="tiles opening-styles '+(list.length>4?'five':'four')+'" role="group" aria-label="'+(window?'Window style':'Door style')+'">'+list.map(s=>tile('data-opening-style="'+s.id+'"',s.label,s.id===now,openingStyleIcons[s.id],s.title)).join('')+'</div>';
}
export {openingStyle,styleInfo};
