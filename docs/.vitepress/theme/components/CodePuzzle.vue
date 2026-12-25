<script setup lang="ts">
import { ref } from 'vue'

defineProps<{
  title?: string
  difficulty?: 'Middle' | 'Senior' | 'Staff'
  tag?: string
}>()

const revealed = ref(false)
const status = ref<'none' | 'known' | 'repeat'>('none')
</script>

<template>
  <div class="code-puzzle" :class="[status]">
    <div class="puzzle-header">
      <div class="puzzle-title-group">
        <span class="puzzle-badge">🧩 Задача</span>
        <strong v-if="title" class="puzzle-title">{{ title }}</strong>
      </div>
      <div class="puzzle-meta">
        <span v-if="tag" class="meta-chip">{{ tag }}</span>
        <span v-if="difficulty" class="meta-chip difficulty">{{ difficulty }}</span>
      </div>
    </div>

    <div class="puzzle-question">
      <slot name="question" />
    </div>

    <div class="puzzle-actions">
      <button type="button" class="toggle-btn" @click="revealed = !revealed">
        {{ revealed ? '🙈 Скрыть ответ и разбор' : '💡 Показать ответ и разбор' }}
      </button>

      <div v-if="revealed" class="self-check">
        <button
          type="button"
          class="check-btn known"
          :class="{ active: status === 'known' }"
          @click="status = status === 'known' ? 'none' : 'known'"
        >
          ✅ Решил верно
        </button>
        <button
          type="button"
          class="check-btn repeat"
          :class="{ active: status === 'repeat' }"
          @click="status = status === 'repeat' ? 'none' : 'repeat'"
        >
          🔁 Повторить
        </button>
      </div>
    </div>

    <div v-if="revealed" class="puzzle-answer">
      <slot name="answer" />
    </div>
  </div>
</template>

<style scoped>
.code-puzzle {
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  padding: 16px;
  margin: 20px 0;
  background: var(--vp-c-bg-soft);
  transition: border-color 0.2s ease;
}
.code-puzzle.known {
  border-color: var(--vp-c-green-1, #10b981);
}
.code-puzzle.repeat {
  border-color: var(--vp-c-yellow-1, #f59e0b);
}
.puzzle-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.puzzle-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
}
.puzzle-badge {
  font-size: 12px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}
.puzzle-meta {
  display: flex;
  gap: 6px;
}
.meta-chip {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--vp-c-divider);
  color: var(--vp-c-text-2);
}
.puzzle-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.toggle-btn {
  padding: 6px 14px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  background: var(--vp-c-brand-1);
  color: #fff;
  cursor: pointer;
  transition: opacity 0.15s;
}
.toggle-btn:hover {
  opacity: 0.9;
}
.self-check {
  display: flex;
  gap: 6px;
}
.check-btn {
  padding: 5px 10px;
  border-radius: 6px;
  font-size: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  cursor: pointer;
}
.check-btn.known.active {
  border-color: #10b981;
  background: rgba(16, 185, 129, 0.12);
}
.check-btn.repeat.active {
  border-color: #f59e0b;
  background: rgba(245, 158, 11, 0.12);
}
.puzzle-answer {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px dashed var(--vp-c-divider);
}
</style>
