export function compare(baseline,cases,pkg){
  const expected=Object.entries(baseline.cases).flatMap(([file,names])=>names.map(name=>JSON.stringify([file,name])))
  const actual=cases.map(({file,name})=>JSON.stringify([file,name]))
  return {missing:expected.filter(k=>!actual.includes(k)).length,added:actual.filter(k=>!expected.includes(k)).length,
    duplicates:actual.length-new Set(actual).size+expected.length-new Set(expected).size,
    failed:cases.filter(c=>c.status!=='PASS').length,packageMismatch:Number(pkg!==baseline.package)}
}
