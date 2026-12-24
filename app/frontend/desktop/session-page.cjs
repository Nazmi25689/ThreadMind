// Keep the most active sessions hot and rotate the rest by immutable ID.
// A timestamp reorder, deletion or insertion cannot pin the cursor to page one.
function sessionPage(picked, limit, cursor) {
  const size=Math.max(1,Math.min(50,Math.floor(Number(limit)||20)))
  const all=picked.slice().sort((a,b)=>String(b.modified).localeCompare(String(a.modified)) || String(a.id).localeCompare(String(b.id)))
  if (all.length<=size || cursor===undefined) return {items:all.slice(0,size),next:'',rotating:false}
  const hot=all.slice(0,Math.floor(size/2))
  const rest=all.slice(hot.length).sort((a,b)=>String(a.id)<String(b.id)?-1:1)
  const start=rest.findIndex(s=>String(s.id)>cursor)
  const older=rest.slice(Math.max(0,start),Math.max(0,start)+size-hot.length)
  return {items:hot.concat(older),next:older.at(-1)===rest.at(-1)?'':String(older.at(-1).id),rotating:true}
}
module.exports={sessionPage}
