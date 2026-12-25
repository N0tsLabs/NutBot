<template>
  <div v-if="todos.length" class="todo-card card">
    <div class="todo-head">
      <ListTodo :size="15" class="todo-icon" />
      <strong>当前执行计划</strong>
      <span class="todo-stat mono">{{ doneCount }}/{{ todos.length }} · {{ percent }}%</span>
    </div>
    <div class="todo-bar">
      <div class="todo-bar-fill" :style="{ width: `${percent}%` }" />
    </div>
    <ul class="todo-list">
      <li v-for="(item, idx) in todos" :key="idx" class="todo-item" :class="item.status">
        <span class="todo-dot">
          <Check v-if="item.status === 'completed'" :size="11" />
          <Loader2 v-else-if="item.status === 'in_progress'" :size="11" class="spin" />
        </span>
        <span class="todo-text">{{ item.content }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { ListTodo, Check, Loader2 } from 'lucide-vue-next';

const props = defineProps({
  todos: { type: Array, default: () => [] },
});

const doneCount = computed(() => props.todos.filter((t) => t.status === 'completed').length);
const percent = computed(() => (props.todos.length ? Math.round((doneCount.value / props.todos.length) * 100) : 0));
</script>

<style scoped>
.todo-card {
  padding: 12px 14px;
  margin-bottom: 12px;
}
.todo-head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.todo-icon {
  color: var(--accent);
}
.todo-stat {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--text-secondary);
}
.todo-bar {
  height: 4px;
  background: var(--bg-muted);
  border-radius: 999px;
  overflow: hidden;
  margin: 8px 0 10px;
}
.todo-bar-fill {
  height: 100%;
  background: var(--accent);
  transition: width 0.3s var(--ease-out);
}
.todo-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.todo-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--text-secondary);
}
.todo-item.completed {
  color: var(--text-muted);
  text-decoration: line-through;
}
.todo-item.in_progress {
  color: var(--text-primary);
  font-weight: 500;
}
.todo-dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 1px solid var(--border-strong);
  display: grid;
  place-items: center;
  flex: none;
}
.todo-item.completed .todo-dot {
  background: var(--success);
  border-color: var(--success);
  color: #fff;
}
.todo-item.in_progress .todo-dot {
  border-color: var(--accent);
  color: var(--accent);
}
.spin {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
</style>
