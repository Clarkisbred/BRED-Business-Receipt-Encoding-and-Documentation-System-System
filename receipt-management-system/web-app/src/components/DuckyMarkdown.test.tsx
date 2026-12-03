import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DuckyMarkdown } from './DuckyMarkdown';

afterEach(() => cleanup());

describe('DuckyMarkdown', () => {
  it('renders common inline and block Markdown styles', () => {
    render(
      <DuckyMarkdown
        content={[
          '**Bold text**',
          '*Italic text*',
          '***Bold + italic***',
          '`inline code`',
          '```js\nconst answer = 42;\n```',
          '> A quoted note',
          '- First item\n- Second item',
          '1. First step\n2. Second step',
        ].join('\n\n')}
      />,
    );

    expect(screen.getByText('Bold text', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText('Italic text', { selector: 'em' })).toBeInTheDocument();
    expect(screen.getByText('Bold + italic').closest('strong')?.querySelector('em')).not.toBeNull();
    expect(screen.getByText('inline code', { selector: 'code' })).toBeInTheDocument();
    expect(screen.getByText('const answer = 42;').closest('pre')).toBeInTheDocument();
    expect(screen.getByText('A quoted note')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getAllByRole('list')[1]).toHaveAttribute('start', '1');
  });

  it('renders raw HTML as text rather than markup', () => {
    const { container } = render(<DuckyMarkdown content={'<img src=x onerror="alert(1)"> **safe text**'} />);

    expect(container.querySelector('img')).toBeNull();
    expect(container).toHaveTextContent('<img src=x onerror="alert(1)"> safe text');
  });
});
