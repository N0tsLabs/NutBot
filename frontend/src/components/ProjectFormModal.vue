<template>
  <Teleport to="body">
    <div v-if="modelValue" class="ws-modal-backdrop" @click.self="$emit('update:modelValue', false)">
      <div class="ws-modal card">
        <div class="ws-modal-head">
          <h3>{{ form.id ? '编辑项目' : '新建项目' }}</h3>
          <button class="btn ghost sm" type="button" @click="$emit('update:modelValue', false)">关闭</button>
        </div>
        <div class="ws-modal-body">
          <label class="ws-field">
            <span class="small muted">项目名称</span>
            <input v-model="form.name" class="input" placeholder="例如：N0tsBot 桌面端重构" />
          </label>
          <label class="ws-field">
            <span class="small muted">目标描述（可选）</span>
            <textarea v-model="form.description" class="input" rows="2" placeholder="简述项目目标或背景" />
          </label>
          <label class="ws-field">
            <span class="small muted">本地工作目录（绑定后右侧可看 Git 变更与代码）</span>
            <div class="ws-dir-row">
              <input v-model="form.workdir" class="input mono" placeholder="点击右侧选择文件夹，或粘贴路径…" />
              <button v-if="isDesktop" class="btn sm" type="button" @click="pickWorkdir">
                <FolderOpen :size="13" /> 选择
              </button>
            </div>
          </label>
          <div class="ws-switch-row">
            <UiSwitch v-model="form.pinned" size="sm" label="置顶该项目" />
          </div>
        </div>
        <div class="ws-modal-foot">
          <button class="btn ghost sm" type="button" @click="$emit('update:modelValue', false)">取消</button>
          <button class="btn primary sm" type="button" :disabled="saving" @click="save">
            {{ saving ? '保存中…' : '保存项目' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, reactive, watch } from 'vue';
import { FolderOpen } from 'lucide-vue-next';
import UiSwitch from './ui/UiSwitch.vue';
import { api } from '../services/api.js';
import { desktop, isDesktop } from '../services/desktop.js';
import { toast } from '../composables/useToast.js';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  project: { type: Object, default: null },
});

const emit = defineEmits(['update:modelValue', 'saved']);

const saving = ref(false);
const form = reactive({
  id: '',
  name: '',
  description: '',
  workdir: '',
  pinned: false,
});

watch(
  () => [props.modelValue, props.project],
  ([open, proj]) => {
    if (!open) return;
    form.id = proj?.id || '';
    form.name = proj?.name || '';
    form.description = proj?.description || '';
    form.workdir = proj?.workdir || '';
    form.pinned = Boolean(proj?.pinned);
  },
  { immediate: true },
);

async function pickWorkdir() {
  try {
    const dir = await desktop?.selectFolder?.();
    if (dir) form.workdir = dir;
  } catch (err) {
    toast(err.message || '选择目录失败', true);
  }
}

async function save() {
  const name = form.name.trim();
  if (!name) {
    toast('请填写项目名称', true);
    return;
  }
  saving.value = true;
  try {
    let savedProject = null;
    if (form.id) {
      const res = await api(`/api/projects/${encodeURIComponent(form.id)}`, {
        method: 'PATCH',
        body: {
          name,
          description: form.description.trim(),
          workdir: form.workdir.trim(),
          pinned: form.pinned,
        },
      });
      savedProject = res?.project || null;
      toast('项目已更新');
    } else {
      const res = await api('/api/projects', {
        method: 'POST',
        body: {
          name,
          description: form.description.trim(),
          workdir: form.workdir.trim(),
          pinned: form.pinned,
        },
      });
      savedProject = res?.project || null;
      toast('项目已创建');
    }
    emit('update:modelValue', false);
    emit('saved', { project: savedProject, created: !form.id });
  } catch (err) {
    toast(err.message || '保存项目失败', true);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.ws-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 3500;
  background: rgba(9, 13, 22, 0.52);
  backdrop-filter: blur(4px);
  display: grid;
  place-items: center;
  padding: 16px;
}
.ws-modal {
  width: 100%;
  max-width: 460px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.ws-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.ws-modal-head h3 {
  margin: 0;
  font-size: 16px;
}
.ws-modal-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ws-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.ws-dir-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ws-switch-row {
  padding-top: 2px;
}
.ws-modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--border-soft);
}
</style>
