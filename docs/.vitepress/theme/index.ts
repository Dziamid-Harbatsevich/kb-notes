import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import { onMounted, onUnmounted } from 'vue'
import CodePuzzle from './components/CodePuzzle.vue'
import Flashcard from './components/Flashcard.vue'
import './custom.css'

const MODULES = [
  { id: 'php', label: 'PHP', prefix: '/php-arch-and-system-design/' },
  { id: 'go', label: 'Go', prefix: '/go-microservices/' },
  { id: 'js', label: 'JS/TS', prefix: '/js-ts/' },
  { id: 'wp', label: 'WP', prefix: '/cms/wp/' },
  { id: 'drupal', label: 'Drupal', prefix: '/cms/drupal/' },
  { id: 'arch', label: 'Arch', prefix: '/architecture/' },
  { id: 'rust', label: 'Rust', prefix: '/rust/' },
]

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('CodePuzzle', CodePuzzle)
    app.component('Flashcard', Flashcard)
  },
  setup() {
    let observer: MutationObserver | null = null

    onMounted(() => {
      const selected = new Set<string>()
      const btnUpdaters: Array<() => void> = []

      const applyFilter = () => {
        const box = document.querySelector('.VPLocalSearchBox')
        if (!box) return

        // Находим все элементы списка результатов, внутри которых есть ссылка <a>
        const items = Array.from(box.querySelectorAll<HTMLLIElement>('li')).filter(
          (li) => li.querySelector('a[href]') !== null
        )

        items.forEach((li) => {
          if (selected.size === 0) {
            li.style.display = ''
            return
          }
          const href = li.querySelector('a')?.getAttribute('href') || ''
          const matched = MODULES.some(
            (m) => selected.has(m.id) && href.includes(m.prefix)
          )
          li.style.display = matched ? '' : 'none'
        })
      }

      const syncAllButtons = () => {
        btnUpdaters.forEach((fn) => fn())
      }

      observer = new MutationObserver(() => {
        const searchBox = document.querySelector('.VPLocalSearchBox .shell')
        if (!searchBox) return

        if (!searchBox.querySelector('.custom-search-filters')) {
          btnUpdaters.length = 0

          const bar = document.createElement('div')
          bar.className = 'custom-search-filters'
          bar.style.cssText =
            'display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:8px 12px;border-bottom:1px solid var(--vp-c-divider);position:relative;z-index:10;'

          // Не даём кликам по самой панели закрывать модалку
          bar.addEventListener('mousedown', (e) => e.stopPropagation())
          bar.addEventListener('click', (e) => e.stopPropagation())

          const createChip = (label: string, isActive: () => boolean, onClick: () => void) => {
            const btn = document.createElement('button')
            btn.type = 'button'
            btn.textContent = label
            btn.style.cssText =
              'padding:2px 10px;border-radius:12px;font-size:12px;font-weight:500;border:1px solid var(--vp-c-divider);cursor:pointer;transition:all .15s;'

            const update = () => {
              const active = isActive()
              btn.style.background = active ? 'var(--vp-c-brand-1)' : 'transparent'
              btn.style.color = active ? '#fff' : 'var(--vp-c-text-2)'
              btn.style.borderColor = active ? 'var(--vp-c-brand-1)' : 'var(--vp-c-divider)'
            }

            update()
            btnUpdaters.push(update)

            // preventDefault на mousedown не даёт инпуту потерять фокус
            btn.addEventListener('mousedown', (e) => {
              e.preventDefault()
              e.stopPropagation()
            })

            btn.addEventListener('click', (e) => {
              e.preventDefault()
              e.stopPropagation()
              onClick()
              syncAllButtons()
              applyFilter()
            })
            return btn
          }

          bar.appendChild(
            createChip(
              'Все',
              () => selected.size === 0,
              () => selected.clear()
            )
          )

          MODULES.forEach((mod) => {
            bar.appendChild(
              createChip(
                mod.label,
                () => selected.has(mod.id),
                () => {
                  if (selected.has(mod.id)) selected.delete(mod.id)
                  else selected.add(mod.id)
                }
              )
            )
          })

          const searchBar = searchBox.querySelector('.search-bar')
          searchBar?.insertAdjacentElement('afterend', bar)
        }

        applyFilter()
      })

      observer.observe(document.body, { childList: true, subtree: true })
    })

    onUnmounted(() => {
      observer?.disconnect()
    })
  },
} satisfies Theme
