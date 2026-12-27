import assert from 'node:assert/strict';
import test from 'node:test';
import { termKeys } from '../src/terms.ts';

test('aliases map independently to compact keys even next to Han text', () => {
  for (const alias of ['RISC-V', 'RISC V', 'riscv', 'ＲＩＳＣ－Ｖ', 'RISC‑V']) {
    assert.deepEqual(termKeys(`讨论${alias}架构`), ['riscv']);
  }
  for (const alias of ['RTL', 'ＲＴＬ', 'R T L', 'r　t　l']) {
    assert.deepEqual(termKeys(alias), ['rtl']);
  }
});

test('deduplicates in speech order and distinguishes SystemVerilog from Verilog', () => {
  assert.deepEqual(termKeys('SystemVerilog、F P G A、System Verilog、FPGA、Verilog、EDA、LLM和AI'),
    ['systemverilog', 'fpga', 'verilog', 'eda', 'llm', 'ai']);
});

test('rejects embedded substrings, identifiers, partial spellings and line joins', () => {
  assert.deepEqual(termKeys('email OpenAI éAI AI2 xRTL GPU_0 _FPGA RTLx riscv64 verilogger 1LLM R TL R T\nL'), []);
  assert.deepEqual(termKeys(''), []);
});

test('caps distinct keys, not matches', () => {
  const words = 'rtl fpga eda llm ai asic soc cpu gpu npu tpu vhdl uvm sram dram hbm pcie ddr';
  assert.deepEqual(termKeys('RTL '.repeat(32) + words), words.split(' ').slice(0, 16));
});
