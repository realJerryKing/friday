// Accept intact acronyms or fully spelled-out letters, not arbitrary word fragments.
const acronyms = ['rtl', 'fpga', 'eda', 'llm', 'ai', 'asic', 'soc', 'cpu', 'gpu', 'npu', 'tpu', 'vhdl', 'uvm', 'sram', 'dram', 'hbm', 'pcie', 'ddr'];
const forms = [
  'risc[ \\t]*(?:[-‐–][ \\t]*)?v', 'system[ \\t]*verilog', 'verilog',
  ...acronyms.flatMap(key => [key, [...key].join('[ \\t]+')]),
];
// Han text often touches the acronym directly; Latin letters and identifier parts must not.
const part = '[\\p{Script=Latin}\\p{N}\\p{M}_]';
const pattern = new RegExp(`(?<!${part})(?:${forms.join('|')})(?!${part})`, 'gu');

/** Search-only keys in first occurrence order. Never rewrite the transcript. */
export function termKeys(text: string): string[] {
  const keys = new Set<string>();
  for (const [term] of text.normalize('NFKC').toLowerCase().matchAll(pattern)) {
    keys.add(term.replace(/[^a-z]/g, ''));
    if (keys.size === 16) break;
  }
  return [...keys];
}
