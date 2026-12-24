// Full workspace frames remain readable by older releases. A local operation
// swaps only its owning project. Workspace changes form an ordering barrier.
export function frameOwner(frame) {
  return frame.projectScope || frame.syncProjectId || ''
}
export function historyIndex(stack,id) {
  for (let i=stack.length-1;i>=0;i--) {
    const frame=stack[i], owner=frameOwner(frame)
    if (frame.externalChange && (!owner || owner===id)) return -1
    if (!owner) return i===stack.length-1 && (!frame.actor || frame.actor===id) ? i : -1
    if (owner===id) return i
  }
  return -1
}
export function restoreFrame(frame,data,view) {
  if(frame.externalChange)return null
  const id=frameOwner(frame)
  if (!id) return {data,v:view,...frame}
  const prev=frame.data.projects.find(p=>p.id===id)
  if (!prev || data.projects[view.p]?.id!==id) return null
  return {
    data:{...data,projects:data.projects.map(p=>p.id===id ? prev : p)},
    v:frame.v && frame.data.projects[frame.v.p]?.id===id ? {...frame.v,p:view.p} : view,
  }
}
