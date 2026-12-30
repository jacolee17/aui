export type PlacesProviderId = "dianping_proxy" | "amap" | "osm";
export type RouteProviderId = "amap" | "osrm";
export type WeatherProviderId = "amap" | "open_meteo" | "wttr" | "ark_web_search";
export type RouteTravelMode = "driving" | "walking" | "cycling";

export interface ConnectorCredentials {
  amapKey?: string;
  dianpingProxyUrl?: string;
  dianpingApiKey?: string;
}

export interface LivePlaceResult {
  id: string;
  name: string;
  address: string;
  category: string;
  lat: number;
  lng: number;
  rating?: string;
  cost?: string;
  openTime?: string;
  photoUrl?: string;
  tel?: string;
  distanceM?: number;
  source: PlacesProviderId;
  sourceLabel: string;
}

export interface LivePlacesResponse {
  query: string;
  city?: string;
  provider: PlacesProviderId;
  providerLabel: string;
  places: LivePlaceResult[];
  fetchedAt: string;
  note?: string;
}

export interface LiveRouteLeg {
  distanceKm: number;
  durationMin: number;
}

export interface LiveRouteResponse {
  mode: RouteTravelMode;
  provider: RouteProviderId;
  providerLabel: string;
  distanceKm: number;
  durationMin: number;
  legs: LiveRouteLeg[];
  polyline: Array<{ lat: number; lng: number }>;
  fetchedAt: string;
}

export interface LiveWeatherDay {
  date: string;
  minC: number;
  maxC: number;
  condition: string;
  precipProbPct: number;
}

export interface LiveWeatherResponse {
  city: string;
  resolvedName: string;
  lat: number;
  lng: number;
  provider: WeatherProviderId;
  providerLabel: string;
  tempC: number;
  feelsLikeC: number;
  humidityPct: number;
  windKmh: number;
  precipProbPct: number;
  condition: string;
  rainWarning: boolean;
  umbrellaAdvice: string;
  clothingAdvice: string;
  daily: LiveWeatherDay[];
  observedAt: string;
}

export interface LiveFxResponse {
  base: string;
  provider: "open_er_api";
  providerLabel: string;
  rates: Record<string, number>;
  updatedAt: string;
}

export type ImageProviderId = "amap" | "serper" | "baidu" | "wikimedia" | "wikipedia";

export interface WebImageResult {
  id: string;
  title: string;
  imageUrl: string;
  sourceUrl?: string;
  sourceLabel: string;
  width?: number;
  height?: number;
  caption?: string;
}

export interface LiveImagesResponse {
  query: string;
  provider: ImageProviderId;
  providerLabel: string;
  images: WebImageResult[];
  fetchedAt: string;
}

export interface LiveDataSourceTrace {
  kind: "weather" | "places" | "route" | "fx" | "images";
  provider: string;
  providerLabel: string;
  query: string;
  latencyMs: number;
  summary: string;
  ok: boolean;
}
