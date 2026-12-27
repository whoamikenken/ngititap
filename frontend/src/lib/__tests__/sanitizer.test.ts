import { describe, expect, it } from 'vitest'
import {
  ALLOWED_FONTS,
  ALLOWED_TEMPLATES,
  sanitizeFontToken,
  sanitizeHexColor,
  sanitizeTemplateToken,
} from '../tenant'

describe('sanitizeHexColor', () => {
  const FALLBACK = '#0F766E'

  it('normalizes valid 6-digit #RRGGBB hex colors to uppercase', () => {
    expect(sanitizeHexColor('#0f766e', FALLBACK)).toBe('#0F766E')
    expect(sanitizeHexColor('#14b8a6', FALLBACK)).toBe('#14B8A6')
    expect(sanitizeHexColor('#4338CA', FALLBACK)).toBe('#4338CA')
    expect(sanitizeHexColor('#f59e0b', FALLBACK)).toBe('#F59E0B')
    expect(sanitizeHexColor('#000000', FALLBACK)).toBe('#000000')
    expect(sanitizeHexColor('#aBcDeF', FALLBACK)).toBe('#ABCDEF')
  })

  it('rejects CSS injection, rgb(), var(), short hex, alpha hex, and javascript payloads', () => {
    const maliciousOrInvalid = [
      '#0F766E; background-image: url(https://evil.test/track.png)',
      '#0F766E} body { display: none; }',
      'red; --clinic-primary: blue',
      'rgb(15, 118, 110)',
      'rgba(15, 118, 110, 0.5)',
      'hsl(175, 77%, 26%)',
      'var(--clinic-primary)',
      'expression(alert(1))',
      'javascript:alert(1)',
      'url(javascript:alert(1))',
      '<script>alert(1)</script>',
      '#fff',
      '#0f7',
      '#1234',
      '#0f766eff',
      '0F766E',
      '#GGGGGG',
      ' #0F766E ',
      'teal',
      '',
      undefined,
    ]

    for (const candidate of maliciousOrInvalid) {
      expect(sanitizeHexColor(candidate, FALLBACK)).toBe(FALLBACK)
    }
  })

  it('returns the caller-provided fallback value on invalid colors', () => {
    expect(sanitizeHexColor('rgb(0,0,0)', '#14B8A6')).toBe('#14B8A6')
    expect(sanitizeHexColor(undefined, '#4338CA')).toBe('#4338CA')
  })
})

describe('sanitizeFontToken', () => {
  it('allows only the five vetted clinic font tokens including alata-instrument', () => {
    expect(ALLOWED_FONTS).toEqual([
      'inter',
      'plus-jakarta',
      'dm-sans',
      'lora',
      'alata-instrument',
    ])
    expect(sanitizeFontToken('inter')).toBe('inter')
    expect(sanitizeFontToken('plus-jakarta')).toBe('plus-jakarta')
    expect(sanitizeFontToken('dm-sans')).toBe('dm-sans')
    expect(sanitizeFontToken('lora')).toBe('lora')
    expect(sanitizeFontToken('alata-instrument')).toBe('alata-instrument')
  })

  it('falls back to inter for unknown, uppercase, empty, or CSS-injection font tokens', () => {
    const invalidTokens = [
      undefined,
      '',
      'Inter',
      'Plus-Jakarta',
      'Alata-Instrument',
      'comic-sans',
      'Arial',
      'inter; } body { color: red }',
      'url(https://evil.test/font.woff2)',
      'inter"><script>alert(1)</script>',
    ]

    for (const token of invalidTokens) {
      expect(sanitizeFontToken(token)).toBe('inter')
    }
  })
})

describe('sanitizeTemplateToken', () => {
  it('allows only the five vetted landing template tokens', () => {
    expect(ALLOWED_TEMPLATES).toEqual([
      'classic',
      'family_general',
      'cosmetic_aesthetic',
      'orthodontics_implants',
      'pediatric_care',
    ])
    expect(sanitizeTemplateToken('classic')).toBe('classic')
    expect(sanitizeTemplateToken('family_general')).toBe('family_general')
    expect(sanitizeTemplateToken('cosmetic_aesthetic')).toBe('cosmetic_aesthetic')
    expect(sanitizeTemplateToken('orthodontics_implants')).toBe('orthodontics_implants')
    expect(sanitizeTemplateToken('pediatric_care')).toBe('pediatric_care')
  })

  it('falls back to classic for unknown, uppercase, empty, or injection template tokens', () => {
    const invalidTemplates = [
      undefined,
      '',
      'Classic',
      'FAMILY_GENERAL',
      'custom_html',
      '../ClassicLandingTemplate',
      'family_general"><script>alert(1)</script>',
      '__proto__',
      'constructor',
    ]

    for (const template of invalidTemplates) {
      expect(sanitizeTemplateToken(template)).toBe('classic')
    }
  })
})
