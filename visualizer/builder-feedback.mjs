/** Short presentation copy. Validation messages and canonical identities stay intact. */
export function conciseBuilderFeedback(message,project=null){
 const text=String(message??''),conflict=/^Column \S+ conflicts with (retained legacy )?keep-open zone (.+)$/.exec(text);
 if(conflict){
  const zones=[...(project?.architecture?.floors??[]).flatMap(f=>f.zones??[]),...(project?.shell?.supportLayout?.keepOpenZones??[])],zone=zones.find(z=>z.id===conflict[2]||z.name===conflict[2]);
  const name=zone?.name??(/^(zone-\d+|legacy[-_])/.test(conflict[2])?'the keep-open area':conflict[2]);
  return 'Column can’t go in '+name+'.';
 }
 if(/^Column \S+ falls outside/.test(text))return 'Place the column inside the house.';
 const objects=(project?.architecture?.floors??[]).flatMap(f=>['walls','rooms','columns','zones'].flatMap(k=>f[k]??[]));
 return text.replace(/\b(Wall|Column|room|zone) ((?:wall|column|room|zone)-\d+)\b/g,(_,kind,id)=>{const o=objects.find(o=>o.id===id);return o?.name?kind+' '+o.name:kind;});
}
