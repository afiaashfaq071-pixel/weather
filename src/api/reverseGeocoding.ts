/** A nearby place name returned by BigDataCloud reverse geocoding. */
export interface ReverseGeocodedPlace {
  name: string;
  admin1?: string;
  country?: string;
}

interface BigDataCloudResponse {
  locality?: unknown;
  city?: unknown;
  principalSubdivision?: unknown;
  countryName?: unknown;
}

const REVERSE_GEOCODE_URL =
  'https://api.bigdatacloud.net/data/reverse-geocode-client';

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Resolve GPS coordinates to a nearby locality.
 * This does not request or display a street address.
 *
 * Returns null if the service has no usable locality or the request fails.
 */
export async function reverseGeocode(
  latitude: number,
  longitude: number,
): Promise<ReverseGeocodedPlace | null> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }

  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    localityLanguage: 'en',
  });

  const controller = new AbortController();

  const timeout = window.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS,
  );

  try {
    const response = await fetch(
      `${REVERSE_GEOCODE_URL}?${params.toString()}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: controller.signal,
      },
    );

    if (!response.ok) {
      return null;
    }

    const raw: unknown = await response.json();

    if (!raw || typeof raw !== 'object') {
      return null;
    }

    const result = raw as BigDataCloudResponse;

    const locality =
      typeof result.locality === 'string'
        ? result.locality.trim()
        : '';

    const city =
      typeof result.city === 'string'
        ? result.city.trim()
        : '';

    // Prefer locality, then fall back to city.
    const name = locality || city;

    // Do not use a province or timezone as a city name.
    if (!name) {
      return null;
    }

    const admin1 =
      typeof result.principalSubdivision === 'string'
        ? result.principalSubdivision.trim()
        : '';

    const country =
      typeof result.countryName === 'string'
        ? result.countryName.trim()
        : '';

    return {
      name,
      ...(admin1 ? { admin1 } : {}),
      ...(country ? { country } : {}),
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}