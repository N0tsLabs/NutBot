import { reactive } from 'vue';

export const confirmState = reactive({
  open: false,
  title: '确认操作',
  message: '',
  confirmText: '确定',
  cancelText: '取消',
  danger: false,
  resolve: null,
});

export function confirmDialog(message, options = {}) {
  return new Promise((resolve) => {
    if (confirmState.resolve) {
      confirmState.resolve(false);
    }
    confirmState.title = options.title || '确认操作';
    confirmState.message = String(message || '');
    confirmState.confirmText = options.confirmText || '确定';
    confirmState.cancelText = options.cancelText || '取消';
    confirmState.danger = Boolean(options.danger);
    confirmState.resolve = resolve;
    confirmState.open = true;
  });
}

export function resolveConfirm(result) {
  const fn = confirmState.resolve;
  confirmState.open = false;
  confirmState.resolve = null;
  if (fn) fn(Boolean(result));
}
