export type Unit = 'metric' | 'imperial';
export type Theme = 'dark' | 'light';
export type View = 'weather' | 'favorites' | 'compare';

export interface Location {
  id: string;
  name: string;
  country: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  /** IANA zone. Present for geocoded results, and stored for GPS locations once known. */
  timezone?: string;
  isCurrent?: boolean;
}

export type WeatherKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder';

/** Raw geocoding API result (everything except coordinates may be absent). */
export interface GeoApiResult {
  id?: number;
  name?: string;
  latitude?: number;
  longitude?: number;
  country?: string;
  country_code?: string;
  admin1?: string;
  timezone?: string;
  /** Postal codes of the place (present for some results; used to validate numeric searches). */
  postcodes?: unknown;
}

type Nullable<T> = (T | null)[];

/**
 * Raw forecast API response. Every field is optional on purpose: Open-Meteo omits
 * variables it has no data for, so nothing may be assumed present.
 */
export interface ForecastApiResponse {
  timezone?: string;
  error?: boolean;
  reason?: string;
  current?: {
    time?: string;
    temperature_2m?: number | null;
    relative_humidity_2m?: number | null;
    apparent_temperature?: number | null;
    is_day?: number | null;
    precipitation?: number | null;
    weather_code?: number | null;
    cloud_cover?: number | null;
    pressure_msl?: number | null;
    wind_speed_10m?: number | null;
    wind_direction_10m?: number | null;
    visibility?: number | null;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: Nullable<number>;
    precipitation_probability?: Nullable<number>;
    weather_code?: Nullable<number>;
    visibility?: Nullable<number>;
    is_day?: Nullable<number>;
  };
  daily?: {
    time?: string[];
    weather_code?: Nullable<number>;
    temperature_2m_max?: Nullable<number>;
    temperature_2m_min?: Nullable<number>;
    sunrise?: Nullable<string>;
    sunset?: Nullable<string>;
    precipitation_probability_max?: Nullable<number>;
    precipitation_sum?: Nullable<number>;
    uv_index_max?: Nullable<number>;
  };
}

/** Normalised forecast used by the UI. All temperatures °C, wind km/h, precipitation mm, distances m. */
export interface Forecast {
  timezone: string;
  fetchedAt: number;
  current: {
    time: string;
    temp: number | null;
    feels: number | null;
    humidity: number | null;
    isDay: boolean;
    precip: number | null;
    code: number | null;
    cloud: number | null;
    pressure: number | null;
    windSpeed: number | null;
    windDir: number | null;
    visibility: number | null;
  };
  hourly: HourPoint[];
  daily: DayPoint[];
}

export interface HourPoint {
  time: string;
  temp: number | null;
  code: number | null;
  pop: number | null;
  isDay: boolean;
}

export interface DayPoint {
  date: string;
  code: number | null;
  max: number | null;
  min: number | null;
  pop: number | null;
  precipSum: number | null;
  sunrise: string | null;
  sunset: string | null;
  uv: number | null;
}
