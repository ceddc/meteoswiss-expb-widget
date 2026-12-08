/** @jsx jsx */
import { React, jsx } from 'jimu-core';
import { withStoreThemeIntlRender } from 'jimu-for-test';
import { fireEvent, within } from '@testing-library/react';
import { WeatherPopup } from '../src/runtime/weather-popup';
import messages from '../src/runtime/translations/default';
import { ForecastStore, initialSnapshot, type ForecastSnapshot } from '../src/shared/forecast-store';
import { samplePoint } from '../src/shared/point-forecast';
import { type Frame, type Manifest, type Metric, type Station } from '../src/shared/weather';
import { grid, locations, mapHours, run, type LocationCase } from './fixtures/popup-consistency-data';

const times = mapHours.map(hour => new Date(Date.parse(run) + hour * 3_600_000).toISOString());
const manifest: Manifest = {
  schemaVersion: 1, source: 'MeteoSwiss', model: 'ICON-CH2-EPS', run, generatedAt: run, member: 'control', grid,
  frames: mapHours.map((hour, index) => ({ hour, validTime: times[index], path: 'icon-ch2/' + String(hour).padStart(3, '0') + '.json' }))
};
const metrics: Metric[] = ['temperature', 'wind', 'precipitation', 'snow', 'temperature'];
const chartNames = ['Température', 'Vent', 'Pluie sur 1 h', 'Neige', 'Température'];
const compassLabels = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
const number = (value: number, digits = 1) => new Intl.NumberFormat('fr-CH', { maximumFractionDigits: digits }).format(value);
const measurement = (text: string) => text === '-' ? null : Number(text);

function stationAt({ name, lat, lon, observation, altitude }: LocationCase): Station | undefined {
  if (!observation) return;
  const [id, timestamp, wind, direction, temperature, precipitation, gust] = observation.split(';');
  const time = timestamp.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3T$4:$5:00Z');
  return {
    id, name, lat, lon, altitude: altitude!, time,
    wind: measurement(wind), direction: measurement(direction), temperature: measurement(temperature),
    precipitation: measurement(precipitation), gust: measurement(gust)
  };
}

function gridFrames(place: LocationCase): Frame[] {
  const atCell = (value: number) => {
    const data = Array<number | null>(grid.width * grid.height).fill(null);
    data[place.cell] = value;
    return data;
  };
  return place.samples.map(([u, v, temperature, precipitation, snow], index) => ({
    run, hour: mapHours[index], validTime: times[index],
    u: atCell(u), v: atCell(v), temperature: atCell(temperature), precipitation: atCell(precipitation), snow: atCell(snow)
  }));
}

function expectedForecast([u, v, temperature, rain, snow]: LocationCase['samples'][number]) {
  const wind = Math.sqrt(u * u + v * v) * 3.6;
  return [number(wind) + ' km/h', number(temperature) + ' °C', number(rain, 2) + ' mm', number(snow) + ' cm'];
}

function expectedFrom(bearing: number) {
  return 'De ' + compassLabels[Math.round(bearing / 22.5) % 16] + ' (' + number(bearing, 0) + '\u00b0)';
}

function verifyForecastWind(container: HTMLElement, [u, v]: LocationCase['samples'][number]) {
  const direction = container.querySelector('.weather-summary .weather-wind-direction')!;
  const wind = Math.sqrt(u * u + v * v);
  if (wind <= 0.1) {
    expect(direction.textContent).toBe(wind === 0 ? 'Vent calme' : 'Direction --');
    expect(direction.querySelector('svg')).toBeNull();
    return;
  }
  const bearing = (Math.atan2(u, v) * 180 / Math.PI + 540) % 360;
  expect(direction.textContent).toBe(expectedFrom(bearing));
  const angle = direction.querySelector('path')?.getAttribute('transform')?.match(/^rotate\((.+)\)$/)?.[1];
  expect(Number(angle)).toBeCloseTo((bearing + 180) % 360);
}

function verifyObservation(panel: HTMLElement, station: Station) {
  const observation = within(panel);
  for (const name of ['Vent', 'Température', 'Pluie sur 10 min', 'Rafale']) expect(observation.getByText(name)).toBeTruthy();
  expect(panel.querySelector('time')?.dateTime).toBe(station.time);
  expect(panel.querySelector('time')?.textContent).toContain('11:30');
  const expected = [[station.wind, 'km/h'], [station.temperature, '°C'], [station.precipitation, 'mm'], [station.gust, 'km/h']] as const;
  expect([...panel.querySelectorAll('dd')].map(el => el.textContent)).toEqual(
    expected.map(([value, unit]) => value === null ? 'Non mesurée' : number(value) + ' ' + unit)
  );
  if (station.wind === 0) {
    expect(observation.getByText('Vent calme')).toBeTruthy();
    expect(panel.querySelector('.weather-bearing')).toBeNull();
  } else if (station.wind !== null && station.direction !== null) {
    const from = station.direction;
    expect(observation.getByText(expectedFrom(from))).toBeTruthy();
    expect(panel.querySelector('.weather-bearing path')?.getAttribute('transform')).toBe('rotate(' + ((from + 180) % 360) + ')');
  }
}

test('the consistency matrix contains 30 distinct stations and 10 distinct free points', () => {
  const stations = locations.filter(place => place.observation);
  expect(new Set(stations.map(place => place.observation!.split(';')[0])).size).toBe(30);
  expect(new Set(locations.filter(place => !place.observation).map(place => place.lon + ',' + place.lat)).size).toBe(10);
  expect(locations).toHaveLength(40);
});

test.each(locations)('$name keeps the observation and forecast values consistent at five map times', place => {
  jest.useFakeTimers({ now: Date.parse('2026-12-06T10:45:00Z') });
  const store = new ForecastStore('https://example.test/data/', 'temperature', jest.fn());
  const container = document.createElement('div');
  document.body.append(container);
  const feature = {} as React.ComponentProps<typeof WeatherPopup>['feature'];
  const view = { width: 800, destroyed: false } as React.ComponentProps<typeof WeatherPopup>['view'];
  let unmount: (() => void) | undefined;
  try {
    const station = stationAt(place);
    const frames = gridFrames(place);
    const hours = frames.slice(0, 4).map((frame, index) => samplePoint(manifest, index, frame, place.lon, place.lat));
    const base: ForecastSnapshot = {
      ...initialSnapshot('temperature', 'ch2'), status: 'ready', manifest, popupOpen: true, station,
      point: station ? undefined : { lon: place.lon, lat: place.lat },
      pointForecastStart: Date.parse(times[0]), pointForecast: { status: 'ready', manifest, hours }
    };
    const surface = (index: number) => <WeatherPopup view={view} store={store} feature={feature} container={container}
      state={{ ...base, frameIndex: index, frame: frames[index], metric: metrics[index] }} />;
    const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(surface(0));
    unmount = ui.unmount;
    const popup = within(container);
    if (station) {
      expect(popup.getByRole('tab', { name: 'Observations', selected: true })).toBeTruthy();
      verifyObservation(popup.getByRole('region', { name: 'Observation' }), station);
      fireEvent.click(popup.getByRole('tab', { name: 'Prévisions 48 h' }));
    } else {
      expect(popup.queryByRole('region', { name: 'Observation' })).toBeNull();
      expect(popup.queryByRole('tab')).toBeNull();
    }

    let popupSurface: Element | null = null;
    for (const [index, validTime] of times.entries()) {
      if (index > 0) ui.rerender(surface(index));
      const outside = index === times.length - 1;
      const hour = 'CH2 +' + mapHours[index] + ' h';
      const chart = container.querySelector('[data-chart-metric="' + metrics[index] + '"]')!;
      expect({ hour, title: within(chart as HTMLElement).getByRole('heading').textContent }).toEqual({ hour, title: chartNames[index] });
      expect(popup.queryByRole('slider')).toBeNull();
      expect([...container.querySelectorAll('.weather-axis time')].map(el => el.getAttribute('datetime'))).toEqual([times[0], times[3]]);
      expect({ hour, readings: [...container.querySelectorAll('[data-reading]')].map(el => el.textContent) })
        .toEqual({ hour, readings: expectedForecast(place.samples[outside ? 0 : index]) });
      verifyForecastWind(container, place.samples[outside ? 0 : index]);
      const reference = container.querySelector<HTMLTimeElement>(outside ? '.weather-map-reading time' : '.weather-current-time time');
      expect(reference?.dateTime).toBe(validTime);
      const marker = chart.querySelector('[data-now-marker]');
      if (outside) {
        expect(marker).toBeNull();
        expect(container.querySelector<HTMLTimeElement>('.weather-summary-time')?.dateTime).toBe(times[0]);
        const mapReading = container.querySelector('[data-outside-map-reading]')!;
        expect(mapReading.textContent).toContain(expectedForecast(place.samples[index])[1]);
        expect(mapReading.querySelector('[data-map-swatch]')).toBeTruthy();
      } else {
        const expectedX = 8 + 284 * (mapHours[index] - mapHours[0]) / 48;
        const markerPath = marker?.getAttribute('d') ?? '';
        expect(Number(/^M(.+) 2V58$/.exec(markerPath)?.[1])).toBeCloseTo(expectedX);
        expect(container.querySelector('[data-outside-map-reading]')).toBeNull();
      }
      const currentSurface = container.querySelector('.meteo-weather-popup');
      if (popupSurface) expect(currentSurface).toBe(popupSurface);
      popupSurface = currentSurface;
    }
    if (station) {
      fireEvent.click(popup.getByRole('tab', { name: 'Observations' }));
      verifyObservation(popup.getByRole('region', { name: 'Observation' }), station);
    }
  } finally {
    unmount?.();
    container.remove();
    store.dispose();
    jest.useRealTimers();
  }
});
