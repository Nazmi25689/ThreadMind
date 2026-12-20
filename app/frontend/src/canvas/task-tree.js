export function taskTree(agent){
  const root={path:'',children:new Map()}
  const paths=[]
  function insert(path,task,index){
    let node=root
    for(const name of path.split('/')){
      if(!node.children.has(name)){
        const child={name,path:node.path?node.path+'/'+name:name,children:new Map()}
        node.children.set(name,child)
        paths.push(child.path)
      }
      node=node.children.get(name)
    }
    Object.assign(node,{task,index})
  }
  insert(agent.primaryTask||'主任务',agent,-1)
  for(const [i,t] of (agent.tasks||[]).entries())insert(t.taskName,t,i)
  return {root,paths}
}
