/** @jsx React.createElement */
import { React, css } from 'jimu-core';
import { styled } from 'jimu-theme';

/** An inline indicator; the surrounding status owns its accessible message. */
export function WeatherSpinner() {
  return <Spinner aria-hidden='true' data-weather-spinner />;
}

const Spinner = styled('span')(({ theme }) => css`
  display: inline-block; flex: 0 0 14px; width: 14px; height: 14px;
  box-sizing: border-box; border-radius: 50%;
  border: 2px solid color-mix(in srgb, ${theme.sys.color.primary.main} 20%, transparent);
  border-block-start-color: ${theme.sys.color.primary.main};
  animation: meteo-spinner-turn .8s linear infinite;
  @keyframes meteo-spinner-turn { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { animation: none; }
`);
