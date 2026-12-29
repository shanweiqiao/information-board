const parameter = 'weather-places';

export function transferableCities(places) {
  return [...new Map(places.filter((place) => place && /^\d+$/.test(place.id)
    && typeof place.name === 'string' && place.name.trim()
    && Number.isFinite(place.latitude) && Math.abs(place.latitude) <= 90
    && Number.isFinite(place.longitude) && Math.abs(place.longitude) <= 180)
    .map(({ id, name, latitude, longitude, region, timezone }) => [String(id), {
      id: String(id), name, latitude, longitude,
      ...(typeof region === 'string' && { region }),
      ...(typeof timezone === 'string' && { timezone }),
    }])).values()];
}

export function weatherPlacesLink(href, places) {
  const cities = transferableCities(places);
  if (!cities.length) return '';
  const url = new URL(href, location.origin);
  url.hash = new URLSearchParams({ [parameter]: JSON.stringify({ version: 1, cities }) });
  return url.href;
}

export function sharedWeatherPlaces(hash) {
  const params = new URLSearchParams(hash.slice(1));
  if (!params.has(parameter)) return undefined;
  const data = JSON.parse(params.get(parameter));
  if (data?.version !== 1 || !Array.isArray(data.cities)) throw new Error('Invalid weather places');
  const cities = transferableCities(data.cities);
  if (!cities.length) throw new Error('No weather places');
  return cities;
}
