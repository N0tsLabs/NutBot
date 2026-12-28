import { api } from '../services/api.js';
import { store, refreshChat, refreshQuickModels, setApprovalMode } from './useAppStore.js';
import { toast } from './useToast.js';
import { confirmDialog } from './useConfirm.js';

const chat = store.chat;
const isImage = (file) => /^image\/(png|jpeg|webp|gif)$/i.test(file.type);
const post = (path, body) => api('/api/' + path, { method: 'POST', body });
const fail = (err) => toast(err.message, true);

export function addFiles(files) {
  for (const file of files) {
    const image = isImage(file);
    if (!file.size) { toast('无法发送空文件', true); continue; }
    if (chat.pendingFiles.filter((f) => isImage(f) === image).length >= (image ? 4 : 6)) {
      toast('每次最多发送 4 张图片和 6 个文件', true);
      continue;
    }
    chat.pendingFiles.push(file);
  }
}

export async function sendMessage(text, onSent) {
  const content = String(text || '').trim();
  const pending = [...chat.pendingFiles];
  if (chat.sending || (!content && !pending.length)) return;
  const reply = chat.replyTo;
  const sid = chat.sessionId;
  const interrupt = chat.pending && sid === 'main';
  if (interrupt && !await confirmDialog('停止当前回答并发送新消息？')) return;
  const body = { sid, text: content, images: [], files: [], interrupt, autoApprove: chat.approvalMode === 'auto' };
  if (reply?.id) body.replyTo = {
    messageId: reply.id, targetSessionId: reply.taskCard?.id || reply.sessionId || sid,
    title: reply.taskCard?.title || reply.title || '引用消息', quote: String(reply.text || reply.content || '').slice(0, 500),
  };
  chat.sending = true;
  try {
    for (const file of pending) {
      const { sha } = await api('/api/blobs', {
        method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file,
      });
      if (!sha) throw new Error('附件上传失败，请重试');
      if (isImage(file)) body.images.push(sha);
      else body.files.push({ sha, name: file.name });
    }
    await post('chat/messages', body);
    chat.pendingFiles = chat.pendingFiles.filter((file) => !pending.includes(file));
    if (chat.replyTo === reply) chat.replyTo = null;
    if (typeof onSent === 'function') onSent();
    if (!store.connected) await refreshChat();
  } catch (err) {
    fail(err);
    if (err.status === 409) void refreshChat().catch(fail);
  } finally {
    chat.sending = false;
  }
}

export async function stopChat() {
  try {
    const res = await post('chat/stop', { sid: chat.sessionId });
    toast(res.stopped ? '已请求停止当前回合' : '没有正在运行的回合');
    await refreshChat();
  } catch (err) { fail(err); }
}

export async function togglePlanMode() {
  try {
    const res = await post('plan', { planMode: !chat.planMode });
    chat.planMode = res.planMode;
    toast(chat.planMode ? '已开启计划模式' : '已退出计划模式');
  } catch (err) { fail(err); }
}

export async function toggleApprovalMode() {
  const next = chat.approvalMode === 'auto' ? 'ask' : 'auto';
  if (next === 'auto' && !await confirmDialog('开启完全权限后，后续文字和语音对话可自动批准工具调用。继续吗？', { danger: true, confirmText: '开启' })) return;
  try {
    await post('voice/permission', { autoApprove: next === 'auto' });
    setApprovalMode(next);
    toast(next === 'auto' ? '已开启完全权限' : '工具调用会先询问你');
  } catch (err) { fail(err); }
}

export async function changeModel({ provider, model }) {
  try {
    await post('models/default', { provider, model });
    await refreshQuickModels();
    toast('已切换到 ' + model);
  } catch (err) { fail(err); }
}

export async function handleCommand(cmd) {
  if (cmd === 'plan') return togglePlanMode();
  if (cmd === 'permission') return toggleApprovalMode();
  if (cmd === 'stop') return stopChat();
  if (cmd === 'goal') { chat.showGoal = true; return; }
  if (cmd === 'model') {
    const select = document.querySelector('.composer .model-select');
    if (!select) return toast('请先到「模型与员工」配置模型', true);
    select.focus();
    try { select.showPicker?.(); } catch { /* 可用方向键选择 */ }
    return;
  }
  try {
    if (cmd === 'export') {
      const sid = chat.sessionId;
      const params = new URLSearchParams({ sid, limit: '500' });
      const pages = [];
      const cursors = new Set();
      for (;;) {
        const data = await api('/api/chat/messages?' + params);
        const page = data.messages || [];
        pages.unshift(page);
        if (!data.hasMore) break;
        const first = page[0];
        if (!first?.id || !first.at || cursors.has(first.id)) throw new Error('无法读取更早的记录，请刷新后重试');
        cursors.add(first.id);
        params.set('beforeId', first.id);
        params.set('before', first.at);
      }
      const lines = pages.flat().map(m => {
        const role = m.role === 'user' ? '我' : m.role === 'assistant' ? store.harness?.profile?.name || '助理' : m.tool || m.role;
        const attachments = [...(m.files || []), ...(m.images || [])].map(file => '附件 · ' + (file.name || file.sha || '图片'));
        return ['## ' + role + ' · ' + (m.at || ''), m.text || m.content, ...attachments].filter(Boolean).join('\n\n');
      });
      if (!lines.length) return toast('当前没有可以导出的消息');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([lines.join('\n\n')], { type: 'text/markdown;charset=utf-8' }));
      link.download = '对话记录-' + Date.now() + '.md';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      toast('已导出 ' + lines.length + ' 条对话记录');
      return;
    }
    if (cmd === 'compact') {
      const result = await post('chat/compact', {});
      toast(result.covered ? '对话上下文已压缩' : '当前没有需要压缩的上下文');
    }
    if (cmd === 'clear' && await confirmDialog('清空此会话的可见消息？已保存的记忆将保留。', { danger: true, confirmText: '清空' })) {
      await post('chat/clear', { sid: chat.sessionId });
      chat.messages = [];
      chat.replyTo = null;
      await refreshChat();
      toast('对话已清空');
    }
  } catch (err) { fail(err); }
}
