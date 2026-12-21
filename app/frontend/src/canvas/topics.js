export const unassigned = '未分类'
export const cleanName = name => name.trim().replace(/\s+/g,' ')
export const topicKey = name => cleanName(name).normalize('NFKC').toLowerCase()

export function topicIndex(names,name) {
  const key=topicKey(name)
  return names.findIndex(t=>topicKey(t)===key)
}

// Suggestions stay in the preview. No writes until the selection is committed.
export function prepareTopics(existing, items) {
  const choices=[...existing]
  const include = name=>{
    const index=topicIndex(choices,name)
    if (index>=0) return index
    return choices.push(cleanName(name))-1
  }
  for (const item of items) {
    if (typeof item.topic==='string') item.topic=include(item.topic)
    else if (item.topic===null) item.topic=include(unassigned)
    else if (!Number.isInteger(item.topic) || !existing[item.topic]) throw Error('主题不存在')
  }
  include(unassigned)
  return choices
}

export function resolveTopics(existing, choices, selected) {
  const names=[...existing]
  for(const item of selected) {
    const name=choices[item.topic]
    if(!name) throw Error('请选择有效主题')
    const index=topicIndex(names,name)
    item.topic=index<0 ? names.push(name)-1 : index
  }
  return names
}
