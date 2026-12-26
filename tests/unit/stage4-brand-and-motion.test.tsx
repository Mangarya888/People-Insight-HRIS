import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandLogo } from '@/components/common/BrandLogo';

describe('Stage 4 — [BRAND-LOGO & MICRO-ANIM] PeopleInsight SVG Brand Logo & Reduced-Motion Micro-Animations', () => {
  it('renders accessible BrandLogo SVG for light & dark variants, with and without wordmark', () => {
    const { container, rerender } = render(<BrandLogo variant="light" size="md" />);
    expect(screen.getByText('PeopleInsight')).toBeInTheDocument();
    expect(screen.getByText('PeopleInsight').className).toContain('text-white');
    const lightSvg = container.querySelector('svg');
    expect(lightSvg).toBeTruthy();
    expect(lightSvg?.querySelectorAll('rect, path, circle').length).toBeGreaterThanOrEqual(3);

    rerender(<BrandLogo variant="dark" size="lg" subtitle="HRIS & People Analytics" />);
    expect(screen.getByText('PeopleInsight').className).toContain('text-foreground');
    expect(screen.getByText('HRIS & People Analytics')).toBeInTheDocument();

    rerender(<BrandLogo variant="dark" size="sm" showWordmark={false} />);
    expect(screen.queryByText('PeopleInsight')).toBeNull();
    const standaloneSvg = screen.getByRole('img', { name: 'PeopleInsight' });
    expect(standaloneSvg.tagName.toLowerCase()).toBe('svg');
  });

  it('defines pi-fade-in, pi-modal-in, pi-shimmer keyframes and @media (prefers-reduced-motion: reduce) in src/styles/index.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
    expect(css).toContain('@keyframes pi-fade-in');
    expect(css).toContain('@keyframes pi-modal-in');
    expect(css).toContain('@keyframes pi-shimmer');
    expect(css).toContain('.pi-fade-in');
    expect(css).toContain('.pi-modal-in');
    expect(css).toContain('.pi-shimmer');
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });

  it('integrates BrandLogo in LoginPage & AppShell, aligns index.html favicon, and uses zero hardcoded hex in BrandLogo.tsx', () => {
    const brandSrc = readFileSync(
      resolve(process.cwd(), 'src/components/common/BrandLogo.tsx'),
      'utf8',
    );
    expect(brandSrc).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(brandSrc).toContain('var(--primary)');
    expect(brandSrc).toContain('var(--brand-celadon)');

    const loginSrc = readFileSync(
      resolve(process.cwd(), 'src/features/auth/LoginPage.tsx'),
      'utf8',
    );
    expect(loginSrc).toContain('BrandLogo');
    expect(loginSrc).toContain("'dark'");
    expect(loginSrc).toContain("'light'");

    const shellSrc = readFileSync(
      resolve(process.cwd(), 'src/app/layouts/AppShell.tsx'),
      'utf8',
    );
    expect(shellSrc).toContain('BrandLogo');
    expect(shellSrc).toContain('variant="light"');

    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('%2313222E');
    expect(html).toContain('%232F6660');
    expect(html).toContain('%2398C4BA');
    expect(html).toContain('%3Ccircle');
  });
});
