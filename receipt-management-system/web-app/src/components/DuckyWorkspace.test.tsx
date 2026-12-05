import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DuckyWorkspace } from './DuckyWorkspace';
import type { ModulePageData } from '../api/modules';

const { saveModuleRecord } = vi.hoisted(() => ({
  saveModuleRecord: vi.fn(),
}));

vi.mock('../api/modules', () => ({ saveModuleRecord }));

function answerPage(answer: string): ModulePageData {
  return {
    key: 'DUCKY',
    title: 'Ducky',
    description: 'Ask BRED’s AI assistant.',
    metrics: [],
    columns: [{ key: 'answer', label: 'Ducky response' }],
    fields: [],
    rows: [{ id: 'answer-1', values: { answer } }],
    canCreate: true,
    canEdit: false,
    canDelete: false,
    primaryActionLabel: 'Ask Ducky',
    submitLabel: 'Send question',
    createAction: 'ask',
  };
}

describe('DuckyWorkspace', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    saveModuleRecord.mockReset().mockResolvedValue(answerPage('Budget is $100.'));
  });

  it('starts conversations, preserves session history, and sends prior turns to Java', async () => {
    render(<DuckyWorkspace active userId="user-1" userName="BRED User" userEmail="user@example.test" />);

    fireEvent.change(screen.getByRole('textbox', { name: 'Message Ducky' }), {
      target: { value: 'What is my budget?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Budget is $100.', { selector: '.ducky-markdown p' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'BRED User profile' })).toHaveTextContent('BU');
    expect(saveModuleRecord).toHaveBeenLastCalledWith('DUCKY', 'ask', {
      question: 'What is my budget?',
      history: [],
    });

    fireEvent.change(screen.getByRole('textbox', { name: 'Message Ducky' }), {
      target: { value: 'Can you explain that?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenLastCalledWith('DUCKY', 'ask', {
      question: 'Can you explain that?',
      history: ['User: What is my budget?', 'Ducky: Budget is $100.'],
    }));

    fireEvent.click(screen.getByRole('button', { name: /New chat/ }));
    expect(screen.getByRole('heading', { name: 'How can I help?' })).toBeInTheDocument();
    expect(screen.queryByText('Budget is $100.')).not.toBeInTheDocument();
  });

  it('restores the prompt and shows an error when Ducky cannot respond', async () => {
    saveModuleRecord.mockRejectedValueOnce(new Error('AI provider unavailable.'));
    render(<DuckyWorkspace active userId="user-1" userName="BRED User" userEmail="user@example.test" />);

    const composer = screen.getByRole('textbox', { name: 'Message Ducky' });
    fireEvent.change(composer, { target: { value: 'Help me plan this project.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('AI provider unavailable.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Message Ducky' })).toHaveValue('Help me plan this project.');
    expect(within(screen.getByRole('log')).queryByText('Help me plan this project.')).not.toBeInTheDocument();
  });

  it('shows an animated thinking status and types formatted assistant responses', async () => {
    let resolveAnswer!: (page: ModulePageData) => void;
    saveModuleRecord.mockReturnValueOnce(new Promise<ModulePageData>((resolve) => {
      resolveAnswer = resolve;
    }));
    render(<DuckyWorkspace active userId="user-1" userName="BRED User" userEmail="user@example.test" />);

    fireEvent.change(screen.getByRole('textbox', { name: 'Message Ducky' }), {
      target: { value: 'Explain the budget.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('status', { name: 'Ducky is thinking' })).toBeInTheDocument();
    expect(document.querySelectorAll('.ducky-thinking-dots i')).toHaveLength(3);

    resolveAnswer(answerPage('**Budget** is $100.'));

    expect(await screen.findByText('Budget', { selector: 'strong' })).toBeInTheDocument();
    expect(await screen.findByText('**Budget** is $100.')).toBeInTheDocument();
  });

  it('renders Markdown in custom messages while sending the original text to Ducky', async () => {
    render(<DuckyWorkspace active userId="user-1" userName="BRED User" userEmail="user@example.test" />);
    const prompt = '**Please summarize this**\n\n- First item\n- Second item';

    fireEvent.change(screen.getByRole('textbox', { name: 'Message Ducky' }), {
      target: { value: prompt },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Please summarize this', {
      selector: '.ducky-markdown.is-user strong',
    })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith('DUCKY', 'ask', {
      question: prompt,
      history: [],
    }));
  });

  it('lets a file be attached and sent without typing a separate prompt', async () => {
    render(<DuckyWorkspace active userId="user-1" userName="BRED User" userEmail="user@example.test" />);
    const file = new File(['receipt text'], 'receipt.txt', { type: 'text/plain', lastModified: 1 });
    const sendButton = screen.getByRole('button', { name: 'Send' });

    expect(sendButton).toBeDisabled();
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });

    expect(screen.getByText('receipt.txt')).toBeInTheDocument();
    expect(sendButton).toBeEnabled();
    fireEvent.click(sendButton);

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith('DUCKY', 'ask', {
      question: 'Please review the attached document and summarize its contents.',
      history: [],
      attachments: [{ name: 'receipt.txt', data: 'cmVjZWlwdCB0ZXh0' }],
    }));
    expect(await screen.findByText('receipt.txt', { selector: '.ducky-message-attachments li' })).toBeInTheDocument();
  });

  it('rejects unsupported attachment types without enabling send', async () => {
    render(<DuckyWorkspace active userId="user-1" userName="BRED User" userEmail="user@example.test" />);
    const file = new File(['not supported'], 'script.exe', { type: 'application/octet-stream' });

    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a supported document or image file.');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(saveModuleRecord).not.toHaveBeenCalled();
  });
});
