<template>
  <svg
    class="brand-svg"
    viewBox="0 0 64 64"
    :width="size"
    :height="size"
    fill="none"
    aria-hidden="true"
  >
    <path d="M32 8l3.5 5.5h-7L32 8Z" fill="currentColor" />
    <path d="M15 24.5L23.5 16h17L49 24.5 46.5 29h-29L15 24.5Z" fill="currentColor" />
    <path d="M19 33h26l-3.2 14.5L32 56l-9.8-8.5L19 33Z" fill="currentColor" />
  </svg>
</template>

<script setup>
defineProps({
  size: { type: [Number, String], default: 24 },
});
</script>

<style scoped>
.brand-svg {
  display: block;
  flex: none;
  color: var(--text-primary);
}
</style>
