import { reactive } from 'vue';

export const confirmState = reactive({
  open: false,
  title: '确认操作',
  message: '',
  confirmText: '确定',
  cancelText: '取消',
  danger: false,
  defaultAction: 'confirm',
  resolve: null,
});

export function confirmDialog(message, options = {}) {
  return new Promise((resolve) => {
    if (confirmState.resolve) {
      confirmState.resolve(false);
    }
    const danger = Boolean(options.danger);
    confirmState.title = options.title || '确认操作';
    confirmState.message = String(message || '');
    confirmState.confirmText = options.confirmText || '确定';
    confirmState.cancelText = options.cancelText || '取消';
    confirmState.danger = danger;
    // 危险操作默认选中取消，普通确认操作默认选中确认（支持通过 defaultAction 显式覆盖）
    confirmState.defaultAction = options.defaultAction || (danger ? 'cancel' : 'confirm');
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
