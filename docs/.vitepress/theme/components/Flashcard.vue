<script setup lang="ts">
import { ref } from 'vue'

defineProps<{
  question: string
  category?: string
}>()

const flipped = ref(false)
</script>

<template>
  <div class="flashcard" @click="flipped = !flipped">
    <div class="flashcard-top">
      <span v-if="category" class="flashcard-cat">{{ category }}</span>
      <span class="flashcard-hint">{{ flipped ? 'Ответ (нажмите, чтобы скрыть)' : 'Нажмите, чтобы проверить себя' }}</span>
    </div>
    <div class="flashcard-q">{{ question }}</div>
    <div v-if="flipped" class="flashcard-a" @click.stop>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.flashcard {
  border: 1px solid var(--vp-c-divider);
  border-left: 4px solid var(--vp-c-brand-1);
  border-radius: 8px;
  padding: 14px 16px;
  margin: 14px 0;
  background: var(--vp-c-bg-soft);
  cursor: pointer;
  transition: transform 0.1s ease, border-color 0.2s ease;
}
.flashcard:hover {
  border-color: var(--vp-c-brand-1);
}
.flashcard-top {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--vp-c-text-2);
  margin-bottom: 6px;
}
.flashcard-cat {
  font-weight: 600;
  color: var(--vp-c-brand-1);
}
.flashcard-q {
  font-weight: 600;
  font-size: 15px;
  color: var(--vp-c-text-1);
}
.flashcard-a {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--vp-c-divider);
  cursor: text;
}
</style>
