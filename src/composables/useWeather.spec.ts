import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref, type EffectScope } from 'vue'
import { ApiError } from '@/api/http'
import { fetchCurrentWeather, fetchForecast } from '@/api/openWeather'
import { useWeather } from './useWeather'
import type { City, CurrentWeather, Forecast } from '@/types/weather'

vi.mock('@/api/openWeather', () => ({
  fetchCurrentWeather: vi.fn(),
  fetchForecast: vi.fn(),
}))

vi.mock('@/stores/settings', () => ({
  useSettingsStore: () => settingsMock,
}))

const settingsMock = reactive({ locale: 'en' })

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function city(id: string): City {
  return { id, name: id, localNames: {}, country: 'UA', lat: 0, lon: 0 }
}

function weather(name: string): CurrentWeather {
  return {
    dt: 0,
    timezone: 0,
    name,
    weather: [],
    main: { temp: 0, feels_like: 0, temp_min: 0, temp_max: 0, pressure: 0, humidity: 0 },
    wind: { speed: 0, deg: 0 },
    clouds: { all: 0 },
    sys: { sunrise: 0, sunset: 0 },
  }
}

function forecast(name: string): Forecast {
  return {
    list: [],
    city: { id: 0, name, country: 'UA', timezone: 0, sunrise: 0, sunset: 0 },
  }
}

const currentMock = vi.mocked(fetchCurrentWeather)
const forecastMock = vi.mocked(fetchForecast)

function respondWith(name: string) {
  currentMock.mockResolvedValueOnce(weather(name))
  forecastMock.mockResolvedValueOnce(forecast(name))
}

async function flush() {
  for (let step = 0; step < 5; step += 1) await nextTick()
}

let scope: EffectScope

beforeEach(() => {
  scope = effectScope()
  currentMock.mockReset()
  forecastMock.mockReset()
})

afterEach(() => scope.stop())

describe('useWeather', () => {
  it('clears the previous city weather when the next request fails', async () => {
    const selected = ref<City | null>(city('kyiv'))
    respondWith('kyiv')
    const state = scope.run(() => useWeather(selected))!
    await flush()
    expect(state.current.value?.name).toBe('kyiv')

    currentMock.mockRejectedValueOnce(new ApiError('notFound'))
    forecastMock.mockResolvedValueOnce(forecast('lviv'))
    selected.value = city('lviv')
    await nextTick()

    expect(state.current.value).toBeNull()
    await flush()
    expect(state.current.value).toBeNull()
    expect(state.forecast.value).toBeNull()
    expect(state.error.value).toBe('notFound')
  })

  it('keeps the data of the same city when a refresh fails', async () => {
    const selected = ref<City | null>(city('kyiv'))
    respondWith('kyiv')
    const state = scope.run(() => useWeather(selected))!
    await flush()

    currentMock.mockRejectedValueOnce(new ApiError('server'))
    forecastMock.mockResolvedValueOnce(forecast('kyiv'))
    await state.reload(true)

    expect(state.current.value?.name).toBe('kyiv')
    expect(state.error.value).toBe('server')
  })

  it('ignores a stale response that arrives after a newer one', async () => {
    const slowCurrent = deferred<CurrentWeather>()
    const slowForecast = deferred<Forecast>()
    currentMock.mockReturnValueOnce(slowCurrent.promise)
    forecastMock.mockReturnValueOnce(slowForecast.promise)

    const selected = ref<City | null>(city('kyiv'))
    const state = scope.run(() => useWeather(selected))!

    respondWith('lviv')
    selected.value = city('lviv')
    await flush()
    expect(state.current.value?.name).toBe('lviv')

    slowCurrent.resolve(weather('kyiv'))
    slowForecast.resolve(forecast('kyiv'))
    await flush()

    expect(state.current.value?.name).toBe('lviv')
    expect(state.forecast.value?.city.name).toBe('lviv')
    expect(state.loading.value).toBe(false)
  })

  it('ignores a stale error that arrives after a newer success', async () => {
    const slowCurrent = deferred<CurrentWeather>()
    currentMock.mockReturnValueOnce(slowCurrent.promise)
    forecastMock.mockResolvedValueOnce(forecast('kyiv'))

    const selected = ref<City | null>(city('kyiv'))
    const state = scope.run(() => useWeather(selected))!

    respondWith('lviv')
    selected.value = city('lviv')
    await flush()

    slowCurrent.reject(new ApiError('server'))
    await flush()

    expect(state.error.value).toBeNull()
    expect(state.current.value?.name).toBe('lviv')
  })

  it('does not update state after the scope is disposed', async () => {
    const slowCurrent = deferred<CurrentWeather>()
    currentMock.mockReturnValueOnce(slowCurrent.promise)
    forecastMock.mockResolvedValueOnce(forecast('kyiv'))

    const state = scope.run(() => useWeather(ref(city('kyiv'))))!
    scope.stop()

    slowCurrent.resolve(weather('kyiv'))
    await flush()

    expect(state.current.value).toBeNull()
  })
})
