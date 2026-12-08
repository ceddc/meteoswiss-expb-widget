/** @jsx React.createElement */
import { React, css, createIntl, createIntlCache, useIntl } from 'jimu-core';
import { styled } from 'jimu-theme';
import { Dropdown, DropdownButton, DropdownItem, DropdownMenu } from 'jimu-ui';
import { CalciteIcon } from 'calcite-components';

const languageNames = { de: 'Deutsch', fr: 'Français', it: 'Italiano', rm: 'Rumantsch Grischun', en: 'English' };
export type WidgetLanguage = keyof typeof languageNames;
export type LanguageChoice = WidgetLanguage | 'auto';

interface LanguageSelection {
  choice: LanguageChoice;
  onChange: (choice: LanguageChoice) => void;
}

export const LanguageSelectionContext = React.createContext<LanguageSelection>(undefined);
const cache = createIntlCache();

export function useWidgetLanguage(): WidgetLanguage {
  const selection = React.useContext(LanguageSelectionContext);
  const host = useIntl().locale.toLowerCase().split(/[-_]/)[0];
  const code = selection?.choice && selection.choice !== 'auto' ? selection.choice : host;
  return Object.prototype.hasOwnProperty.call(languageNames, code) ? code as WidgetLanguage : 'fr';
}

export function useWidgetText(catalogues: Record<WidgetLanguage, Record<string, string>>) {
  const language = useWidgetLanguage();
  return React.useMemo(() => {
    const locale = language + '-CH';
    const intl = createIntl({ locale, defaultLocale: locale, messages: catalogues[language] }, cache);
    return (id: string, values?: Record<string, string | number>) => intl.formatMessage({ id }, values);
  }, [catalogues, language]);
}

export function LanguagePicker({ t }: { t: (id: string) => string }) {
  const selection = React.useContext(LanguageSelectionContext);
  const language = useWidgetLanguage();
  if (!selection) return null;
  const label = t('meteoLanguage') + ' (' + languageNames[language] + ')';
  const options: Array<[LanguageChoice, string]> = [['auto', t('meteoAutomatic')], ...Object.entries(languageNames) as Array<[WidgetLanguage, string]>];
  return <LanguageMenu>
    <Dropdown>
      <DropdownButton className='meteo-language-button' type='tertiary' size='sm' arrow={false} aria-label={label} title={label}>
        <span className='meteo-language-label' aria-hidden='true'><CalciteIcon icon='globe' scale='s' />{language.toUpperCase()}</span>
      </DropdownButton>
      <DropdownMenu alignment='end' appendToBody>
        {options.map(([code, name]) => <DropdownItem key={code} lang={code === 'auto' ? language : code}
          active={code === selection.choice} activeIcon onClick={() => selection.onChange(code)}>{name}</DropdownItem>)}
      </DropdownMenu>
    </Dropdown>
  </LanguageMenu>;
}

const LanguageMenu = styled('div')(({ theme }) => css`
  flex: 0 0 auto;
  .meteo-language-button {
    display: inline-flex; align-items: center; justify-content: center; gap: 4px;
    min-height: 30px; padding: 3px 7px; border: 1px solid ${theme.sys.color.divider.secondary};
    border-radius: 4px; color: ${theme.sys.color.surface.paperText}; background: ${theme.sys.color.surface.paper};
    font: inherit; font-size: 11px; font-weight: 600; letter-spacing: .03em;
  }
  .meteo-language-label { display: inline-flex; align-items: center; gap: 5px; line-height: 1; }
  .meteo-language-button:hover, .meteo-language-button[aria-expanded=true] { background: ${theme.sys.color.action.hover}; }
`);
