<template>
  <SlideDrawer v-model="store.chat.showGoal" title="长期目标">
    <form class="goal-fields" @submit.prevent="save(goal ? 'edit' : 'create')">
      <p v-if="goal">状态 {{ status[goal.status] || goal.status }} · 已执行 {{ goal.rounds || 0 }} 轮</p>
      <label>目标内容<textarea v-model="objective" class="input" required rows="5" /></label>
      <label>最大轮次<input v-model.number="maxRounds" class="input" type="number" required min="1" max="100" /></label>
      <p class="small muted">创建或恢复目标后，助手将自动开始执行。</p>
      <button type="submit" class="btn primary" :disabled="busy">{{ goal ? '保存修改' : '创建并开始执行' }}</button>
      <template v-if="goal">
        <button v-for="act in actions" :key="act" type="button" class="btn ghost" :disabled="busy" @click="save(act)">{{ labels[act] }}</button>
      </template>
    </form>
  </SlideDrawer>
</template>
<script setup>
import { computed, ref } from 'vue';
import SlideDrawer from '../SlideDrawer.vue';
import { store } from '../../composables/useAppStore.js';
import { api } from '../../services/api.js';
import { toast } from '../../composables/useToast.js';
import { confirmDialog } from '../../composables/useConfirm.js';
const goal = computed(() => store.chat.goal);
const objective = ref(goal.value?.objective || '');
const maxRounds = ref(goal.value?.maxRounds || 5);
const busy = ref(false);
const status = { paused: '已暂停', active: '执行中', complete: '已完成', blocked: '受阻' };
const labels = { paused: '暂停', active: '恢复执行', complete: '标记完成', clear: '移除目标' };
const actions = computed(() => [goal.value?.status === 'active' ? 'paused' : 'active', 'complete', 'clear']);
async function save(action) {
  if (busy.value || (action === 'clear' && !await confirmDialog('确定移除当前目标？', { danger: true, confirmText: '移除' }))) return;
  busy.value = true;
  try {
    const res = await api('/api/goal', { method: 'POST', body: { action, objective: objective.value, maxRounds: maxRounds.value } });
    store.chat.goal = res.goal;
    store.chat.showGoal = false;
    toast(action === 'create' && !res.started ? '目标已保存，首轮尚未启动' : '目标已更新');
  } catch (err) { toast(err.message, true); }
  finally { busy.value = false; }
}
</script>
<style scoped>
.goal-fields { display:grid; gap:14px; }
.goal-fields .input { display:block; width:100%; margin-top:6px; }
</style>
