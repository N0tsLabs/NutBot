import { ref } from 'vue';

const toasts = ref([]);
let seq = 0;

export function toast(message, bad = false, duration = 3000) {
  const id = ++seq;
  const text = String(message || '');
  toasts.value = toasts.value.filter(item => item.message !== text || item.bad !== bad).slice(-2);
  toasts.value.push({ id, message: text, bad });
  setTimeout(() => {
    toasts.value = toasts.value.filter((item) => item.id !== id);
  }, duration);
}

export function useToast() {
  return { toasts, toast };
}
