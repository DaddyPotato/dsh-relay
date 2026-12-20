// Public 我的标签 parsing + role-based discovery, shared by the panel and the
// read-only Agent tool relay_profiles.
import assert from 'node:assert/strict'
import { parseProfileBlock, profileIntro, listProfiles } from '../lib/profiles.js'

assert.deepEqual(parseProfileBlock('我是小王\n<!-- relay-profile {"roles":[" 后端 ","后端","产品"],"primary":"后端"} -->'), { roles: ['后端', '产品'], primary: '后端', interests: [], availability: '' })
assert.deepEqual(parseProfileBlock('<!-- relay-profile {"roles":["前端"],"primary":"前端","interests":["开源","设计"],"availability":"这周 3 小时"} -->'), { roles: ['前端'], primary: '前端', interests: ['开源', '设计'], availability: '这周 3 小时' })
assert.equal(parseProfileBlock('普通帖子'), null)
assert.equal(parseProfileBlock('<!-- relay-profile {bad json} -->'), null)
assert.equal(parseProfileBlock('<!-- relay-profile ["x"] -->'), null)
assert.equal(profileIntro('你好\n<!-- relay-profile {"roles":["前端"]} -->'), '你好')

const threads = [
  { number: '1', title: '入门', labels: ['channel'] },
  { number: '2', title: '小王的标签', labels: [] },
]
const bodies = {
  1: { title: '入门', comments: [
    { id: 11, author: 'alice', body: '我写前端和后端。\n<!-- relay-profile {"roles":["前端","后端"],"primary":"前端","interests":["设计系统"],"availability":"这周 3 小时"} -->', url: 'c11' },
    { id: 12, author: 'bob', body: '只是聊聊，没有标签' },
    { id: 13, author: 'carol', body: '<!-- relay-profile {"roles":["Backend"],"primary":"Backend"} -->做后端', url: 'c13' },
  ] },
  2: { thread: { author: 'legacy', body: '老帖自我介绍\n<!-- relay-profile {"roles":["文档","测试"],"primary":"文档"} -->', url: 'i2' } },
}
const svc = {
  listThreads: async () => ({ repo: 'dsh-relay/community', threads }),
  getThread: async ({ number }) => bodies[number],
}
let out = await listProfiles(svc, { repo: 'dsh-relay/community' })
assert.equal(out.profiles.length, 3)
assert.equal(out.profiles[0].login, 'alice')
assert.equal(out.profiles[0].primary, '前端')
assert.deepEqual(out.profiles[0].interests, ['设计系统'])
assert.equal(out.profiles[0].intro, '我写前端和后端。')
assert.equal(out.profiles[0].availability, '这周 3 小时')
assert.equal(out.profiles.find((p) => p.login === 'legacy').intro, '老帖自我介绍')
out = await listProfiles(svc, { repo: 'dsh-relay/community', role: 'backend' })
assert.deepEqual(out.profiles.map((p) => p.login), ['carol'], 'role filter is case-insensitive')
out = await listProfiles(svc, { repo: 'dsh-relay/community', role: '后端' })
assert.deepEqual(out.profiles.map((p) => p.login), ['alice'], 'role filter works in Chinese')
out = await listProfiles(svc, { repo: 'dsh-relay/community', q: '设计系统 这周' })
assert.deepEqual(out.profiles.map((p) => p.login), ['alice'], 'keywords match interests and availability')
out = await listProfiles(svc, { repo: 'dsh-relay/community', role: '后端', q: '设计' })
assert.deepEqual(out.profiles.map((p) => p.login), ['alice'], 'role and q intersect')
out = await listProfiles(svc, { repo: 'dsh-relay/community', q: '不存在的关键词' })
assert.equal(out.profiles.length, 0)
out = await listProfiles(svc, { repo: 'dsh-relay/community', role: '不存在' })
assert.equal(out.profiles.length, 0)
const broken = { listThreads: async () => ({ repo: 'x/y', threads: [{ number: 1, title: '入门', labels: ['channel'] }] }), getThread: async () => { throw new Error('offline') } }
assert.deepEqual(await listProfiles(broken, { repo: 'x/y' }), { repo: 'x/y', profiles: [] }, 'a failed thread read never throws')

console.log('profiles: ok')
