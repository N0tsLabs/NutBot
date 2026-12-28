<template>
  <aside class="workbench" :style="{ width: `${width}px` }">
    <!-- 左侧拖拽分隔条 -->
    <div class="wb-resizer" title="拖拽调整宽度" @mousedown="startResize" />

    <!-- 顶栏 Tab + 关闭按钮 -->
    <header class="wb-header">
      <div class="wb-tabs">
        <button
          type="button"
          class="wb-tab"
          :class="{ active: activeTab === 'files' }"
          @click="$emit('update:activeTab', 'files')"
        >
          <FolderCode :size="14" />
          <span>文件与代码</span>
        </button>
        <button
          v-if="isDesktop"
          type="button"
          class="wb-tab"
          :class="{ active: activeTab === 'browser' }"
          @click="$emit('update:activeTab', 'browser')"
        >
          <Globe :size="14" />
          <span>内置浏览器</span>
        </button>
      </div>
      <button class="btn ghost sm" type="button" title="收起侧边栏" @click="$emit('close')">
        <PanelRightClose :size="15" />
      </button>
    </header>

    <!-- Tab 1：文件树 + 代码查看器 -->
    <div v-show="activeTab === 'files'" class="wb-files-pane">
      <div class="wb-tree-bar">
        <span class="mono small muted wb-root-label" :title="workspaceRoot">{{ shortRoot }}</span>
        <button class="btn ghost sm" type="button" title="刷新目录" @click="reloadTree">
          <RefreshCw :size="13" />
        </button>
      </div>

      <div class="wb-files-split">
        <!-- 文件树 -->
        <div class="wb-tree-list">
          <div v-if="treeLoading && !flatNodes.length" class="muted small wb-empty">加载目录中…</div>
          <div v-else-if="!flatNodes.length" class="muted small wb-empty">工作区暂无文件</div>
          <button
            v-for="node in flatNodes"
            :key="node.path"
            type="button"
            class="tree-row"
            :class="{ active: selectedPath === node.path, dir: node.type === 'dir' }"
            :style="{ paddingLeft: `${10 + node.depth * 14}px` }"
            @click="onNodeClick(node)"
          >
            <ChevronRight
              v-if="node.type === 'dir'"
              :size="13"
              class="tree-chevron"
              :class="{ open: expandedDirs[node.path] }"
            />
            <Folder v-if="node.type === 'dir'" :size="14" class="tree-ic dir-ic" />
            <FileCode v-else :size="14" class="tree-ic file-ic" />
            <span class="tree-name">{{ node.name }}</span>
          </button>
        </div>

        <!-- 代码查看器 -->
        <div class="wb-code-pane">
          <template v-if="selectedPath">
            <div class="code-bar">
              <span class="mono small code-path" :title="selectedPath">{{ selectedPath }}</span>
              <div class="code-actions">
                <button class="btn ghost sm" type="button" title="复制代码" @click="copyCode">
                  <Copy :size="13" />
                </button>
                <button class="btn ghost sm" type="button" title="重新读取" @click="openFile(selectedPath)">
                  <RefreshCw :size="13" />
                </button>
              </div>
            </div>
            <div v-if="fileLoading" class="muted small wb-empty">读取文件中…</div>
            <div v-else-if="fileData?.tooLarge" class="muted small wb-empty">文件超过 512 KB，暂不在线预览</div>
            <div v-else-if="fileData?.binary" class="muted small wb-empty">二进制文件，不支持文本预览</div>
            <div v-else class="code-scroll">
              <table class="code-table mono">
                <tbody>
                  <tr v-for="(line, idx) in codeLines" :key="idx">
                    <td class="line-no">{{ idx + 1 }}</td>
                    <td class="line-code">{{ line || ' ' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
          <div v-else class="wb-empty muted small">
            从上方文件树选择任意文件即可在此查看代码
          </div>
        </div>
      </div>
    </div>

    <!-- Tab 2：内置浏览器 -->
    <div v-show="activeTab === 'browser'" class="wb-browser-pane">
      <div class="bb-toolbar">
        <button class="btn ghost sm" type="button" title="后退" @click="browserAction('back')">‹</button>
        <button class="btn ghost sm" type="button" title="前进" @click="browserAction('forward')">›</button>
        <button class="btn ghost sm" type="button" title="刷新" @click="browserAction('reload')">⟳</button>
        <button
          class="btn ghost sm"
          type="button"
          :class="{ 'is-active': picking }"
          title="选择页面元素（设计模式）"
          @click="togglePick"
        >
          <Crosshair :size="13" /> 拾取
        </button>
        <input
          v-model="address"
          class="input bb-addr"
          placeholder="输入网址，回车打开"
          @keyup.enter="navigate"
        />
      </div>
      <div ref="browserBodyRef" class="bb-viewport">
        <span v-if="!isDesktop" class="muted small">内置浏览器仅在桌面端可用</span>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import {
  FolderCode, Globe, PanelRightClose, RefreshCw, ChevronRight, Folder, FileCode, Copy, Crosshair,
} from 'lucide-vue-next';
import { api } from '../../services/api.js';
import { desktop, isDesktop } from '../../services/desktop.js';
import { addFiles } from '../../composables/useChatActions.js';
import { toast } from '../../composables/useToast.js';

const props = defineProps({
  visible: { type: Boolean, default: false },
  activeTab: { type: String, default: 'files' },
  width: { type: Number, default: 480 },
});

const emit = defineEmits(['update:activeTab', 'update:width', 'close']);

/* ---------------- 文件树与代码查看 ---------------- */
const workspaceRoot = ref('');
const treeLoading = ref(false);
const dirCache = reactive({});
const expandedDirs = reactive({});
const selectedPath = ref('');
const fileLoading = ref(false);
const fileData = ref(null);

const shortRoot = computed(() => {
  const r = workspaceRoot.value;
  if (!r) return '工作区';
  const parts = r.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : r;
});

async function loadDir(dir = '') {
  treeLoading.value = true;
  try {
    const res = await api(`/api/workspace/tree?dir=${encodeURIComponent(dir)}`);
    if (res?.root) workspaceRoot.value = res.root;
    dirCache[dir] = res?.entries || [];
  } catch (err) {
    toast(err.message, true);
  } finally {
    treeLoading.value = false;
  }
}

async function reloadTree() {
  for (const k of Object.keys(dirCache)) delete dirCache[k];
  await loadDir('');
  for (const dir of Object.keys(expandedDirs)) {
    if (expandedDirs[dir]) await loadDir(dir);
  }
}

const flatNodes = computed(() => {
  const out = [];
  const walk = (dir, depth) => {
    const items = dirCache[dir] || [];
    for (const item of items) {
      out.push({ ...item, depth });
      if (item.type === 'dir' && expandedDirs[item.path]) {
        walk(item.path, depth + 1);
      }
    }
  };
  walk('', 0);
  return out;
});

async function onNodeClick(node) {
  if (node.type === 'dir') {
    const next = !expandedDirs[node.path];
    expandedDirs[node.path] = next;
    if (next && !dirCache[node.path]) {
      await loadDir(node.path);
    }
    return;
  }
  await openFile(node.path);
}

async function openFile(path) {
  selectedPath.value = path;
  fileLoading.value = true;
  try {
    fileData.value = await api(`/api/workspace/file?path=${encodeURIComponent(path)}`);
  } catch (err) {
    fileData.value = null;
    toast(err.message, true);
  } finally {
    fileLoading.value = false;
  }
}

const codeLines = computed(() => {
  const content = fileData.value?.content ?? '';
  return content.split(/\r?\n/);
});

async function copyCode() {
  const text = fileData.value?.content || '';
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制文件内容');
  } catch {
    toast('复制失败', true);
  }
}

/* ---------------- 内置浏览器 ---------------- */
const address = ref('');
const picking = ref(false);
const browserBodyRef = ref(null);
let resizeObserver = null;

function syncBrowserBounds() {
  if (!isDesktop) return;
  if (!props.visible || props.activeTab !== 'browser' || !browserBodyRef.value) {
    void desktop.builtinBrowser?.hide();
    return;
  }
  const rect = browserBodyRef.value.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 40) return;
  void desktop.builtinBrowser?.show({
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.max(200, Math.round(rect.width)),
    height: Math.max(150, Math.round(rect.height)),
  });
}

async function browserAction(name, args) {
  try {
    const result = await desktop?.builtinBrowser?.action(name, args);
    if (result?.url) address.value = result.url;
    return result;
  } catch (err) {
    toast(err.message, true);
  }
}

function navigate() {
  const url = address.value.trim();
  if (!url) return;
  void browserAction('navigate', { url });
}

async function togglePick() {
  if (picking.value) return browserAction('pickcancel');
  if (!isDesktop) return toast('请在桌面端拾取元素', true);
  picking.value = true;
  try {
    const res = await browserAction('pick');
    if (!res?.element || !props.visible) return;
    const contextUrl = '/design-context.js';
    const { buildDesignContext } = await import(/* @vite-ignore */ contextUrl);
    const text = buildDesignContext(res.element);
    if (!text) return toast('未获取到元素信息', true);
    const files = [new File([text], `设计上下文-${res.element.tag}.txt`, { type: 'text/plain' })];
    if (res.dataUrl?.startsWith('data:image/png;base64,')) {
      const bytes = Uint8Array.from(atob(res.dataUrl.split(',')[1]), (ch) => ch.charCodeAt(0));
      files.push(new File([bytes], '选区截图.png', { type: 'image/png' }));
    }
    addFiles(files);
    toast('已将选中元素放入对话附件');
  } catch (err) {
    toast(err.message, true);
  } finally {
    picking.value = false;
  }
}

/* ---------------- 拖拽调整宽度 ---------------- */
function startResize(e) {
  e.preventDefault();
  const startX = e.clientX;
  const startW = props.width;
  const onMove = (ev) => {
    const delta = startX - ev.clientX;
    const nextW = Math.max(320, Math.min(780, startW + delta));
    emit('update:width', nextW);
    syncBrowserBounds();
  };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    syncBrowserBounds();
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}

watch(
  () => [props.visible, props.activeTab],
  ([vis, tab]) => {
    if (vis && tab === 'files' && !dirCache['']) {
      void loadDir('');
    }
    if (!vis && picking.value) {
      void browserAction('pickcancel');
      picking.value = false;
    }
    nextTick(() => syncBrowserBounds());
  },
  { immediate: true },
);

onMounted(() => {
  window.addEventListener('resize', syncBrowserBounds);
  if (typeof ResizeObserver !== 'undefined' && browserBodyRef.value) {
    resizeObserver = new ResizeObserver(() => syncBrowserBounds());
    resizeObserver.observe(browserBodyRef.value);
  }
});

onUnmounted(() => {
  window.removeEventListener('resize', syncBrowserBounds);
  resizeObserver?.disconnect();
  if (isDesktop) void desktop.builtinBrowser?.hide();
});
</script>

<style scoped>
.workbench {
  position: relative;
  flex: none;
  height: 100%;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--border-soft);
  background: var(--bg-surface);
  min-width: 320px;
  max-width: 780px;
}
.wb-resizer {
  position: absolute;
  left: -3px;
  top: 0;
  bottom: 0;
  width: 6px;
  cursor: col-resize;
  z-index: 15;
}
.wb-resizer:hover {
  background: var(--accent-soft);
}
.wb-header {
  height: 52px;
  flex: none;
  padding: 0 12px;
  border-bottom: 1px solid var(--border-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.wb-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
}
.wb-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--text-secondary);
  transition: background 0.15s ease, color 0.15s ease;
}
.wb-tab:hover {
  background: var(--bg-muted);
  color: var(--text-primary);
}
.wb-tab.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 500;
}

/* 文件与代码区 */
.wb-files-pane {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.wb-tree-bar {
  flex: none;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.wb-root-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wb-files-split {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.wb-tree-list {
  flex: 0 0 38%;
  min-height: 140px;
  overflow-y: auto;
  padding: 6px 4px;
  border-bottom: 1px solid var(--border-soft);
}
.tree-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 27px;
  padding-right: 10px;
  border-radius: 6px;
  font-size: 12.5px;
  color: var(--text-secondary);
  text-align: left;
}
.tree-row:hover {
  background: var(--bg-muted);
  color: var(--text-primary);
}
.tree-row.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 500;
}
.tree-chevron {
  flex: none;
  transition: transform 0.15s ease;
}
.tree-chevron.open {
  transform: rotate(90deg);
}
.tree-ic {
  flex: none;
}
.dir-ic {
  color: var(--accent);
}
.file-ic {
  color: var(--text-muted);
}
.tree-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wb-code-pane {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-app);
}
.code-bar {
  flex: none;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: var(--bg-surface);
}
.code-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-secondary);
}
.code-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.code-scroll {
  flex: 1;
  overflow: auto;
  padding: 8px 0;
}
.code-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  line-height: 1.55;
}
.line-no {
  width: 42px;
  padding: 0 10px 0 8px;
  text-align: right;
  color: var(--text-muted);
  user-select: none;
  vertical-align: top;
}
.line-code {
  padding-right: 14px;
  white-space: pre;
  color: var(--text-primary);
}
.wb-empty {
  flex: 1;
  display: grid;
  place-items: center;
  padding: 20px;
  text-align: center;
}

/* 内置浏览器区 */
.wb-browser-pane {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.bb-toolbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border-soft);
}
.bb-addr {
  flex: 1;
  min-width: 0;
  height: 28px;
  font-size: 12px;
}
.bb-viewport {
  flex: 1;
  min-height: 0;
  display: grid;
  place-items: center;
  background: var(--bg-app);
}
.is-active {
  background: var(--accent-soft) !important;
  color: var(--accent) !important;
}
</style>
