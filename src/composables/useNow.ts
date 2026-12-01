import { onBeforeUnmount, onMounted, readonly, ref } from 'vue'

const MINUTE = 60 * 1000

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

export function useNow(interval = MINUTE) {
  const now = ref(nowSeconds())
  let timer: ReturnType<typeof setInterval> | undefined

  onMounted(() => {
    timer = setInterval(() => (now.value = nowSeconds()), interval)
  })

  onBeforeUnmount(() => clearInterval(timer))

  return readonly(now)
}
