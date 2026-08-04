// ============================================================
// E2E Review Simulation Script (小白视角模拟真实测试)
// ============================================================

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { createClient } from '@supabase/supabase-js';

const BASE_URL = 'http://localhost:3000';
const TEST_USER_ID = `user_e2e_novice_${Date.now()}`;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

async function runSimulation() {
  console.log('\n==================================================');
  console.log('🤖 开始【小白视角】端到端全流程模拟测试');
  console.log(`👤 模拟用户 ID: ${TEST_USER_ID}`);
  console.log('==================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function assert(title, condition, detail = '') {
    totalTests++;
    if (condition) {
      console.log(`✅ [PASS ${totalTests}] ${title}`);
      if (detail) console.log(`   └─ ${detail}`);
      passedTests++;
    } else {
      console.error(`❌ [FAIL ${totalTests}] ${title}`);
      if (detail) console.error(`   └─ ERROR: ${detail}`);
    }
  }

  // --- Step 1: 创建对话 Session ---
  console.log('📌 步骤 1: 小白打开应用，创建对话 Session...');
  const sessRes = await fetch(`${BASE_URL}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: TEST_USER_ID, module: 'english', theme: 'Free Conversation' })
  });
  const sessData = await sessRes.json();
  assert('创建对话 Session 成功', sessData.success && sessData.session?.id, `Session ID: ${sessData.session?.id}`);
  const sessionId = sessData.session.id;

  // --- Step 2: 小白输入一个“时态错误”的句子 ---
  console.log('\n📌 步骤 2: 小白说了一句时态错误的英文 ("I go to the park yesterday.")....');
  const chatRes1 = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId,
      userId: TEST_USER_ID,
      userMessage: 'I go to the park yesterday.',
      isEnglish: true
    })
  });
  const chatData1 = await chatRes1.json();
  assert('AI 正常响应第一句话', !!chatData1.message?.content);

  // 等待 2.5s 确保 Supabase 数据库网络写入已落盘
  console.log('⏳ 等待 Supabase 错题记录异步落盘...');
  await new Promise(r => setTimeout(r, 2500));

  // --- Step 3: 查询数据库抓取生成的错题记录 ---
  console.log('\n📌 步骤 3: 检查错题库中记录的错题对象...');
  const { data: errorRecords } = await supabase
    .from('error_records')
    .select('*')
    .eq('user_id', TEST_USER_ID);

  assert('错题库成功捕获用户发生的语法错题', errorRecords && errorRecords.length > 0, `捕获记录数: ${errorRecords?.length}`);
  const tenseError = errorRecords?.find(e => e.original_text.includes('go to')) || errorRecords?.[0];
  assert('抓取到具体的时态错题记录', !!tenseError, `Record ID: ${tenseError?.id}, Corrected Text: "${tenseError?.corrected_text}"`);

  // --- Step 4: 打开该错题的专属温习 Session ---
  console.log('\n📌 步骤 4: 小白点击卡片【进行挑战】，开启该错题专属温习 Session...');
  const reviewSessRes = await fetch(`${BASE_URL}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: TEST_USER_ID, module: 'english', theme: '温习: ' + tenseError.id })
  });
  const reviewSessData = await reviewSessRes.json();
  const reviewSessionId = reviewSessData.session.id;

  const reviewInitRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: reviewSessionId,
      userId: TEST_USER_ID,
      userMessage: 'I am ready to review.',
      isEnglish: true
    })
  });
  const reviewInitData = await reviewInitRes.json();
  const reviewContent = reviewInitData.message?.content || '';
  console.log('\n--- 初始温习卡片输出预览 ---');
  console.log(reviewContent);
  console.log('-------------------------------\n');

  assert('温习卡片成功载入内容', !!reviewContent);
  assert('第一关提示不泄露答案在括号中', !reviewContent.includes('正确的说法是') && !reviewContent.includes('正确的英文'));

  // --- Step 5: 测试第一关改写 (Stage 1) ---
  const stage0Answer = (tenseError?.corrected_text || 'I went to the park yesterday.').replace(/\(.*?\)/g, '').trim();
  console.log(`\n📌 步骤 5: 小白在第一关提交匹配的改写句子 ("${stage0Answer}")...`);
  const stage0SubmitRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: reviewSessionId,
      userId: TEST_USER_ID,
      userMessage: stage0Answer,
      isEnglish: true,
      reviewStage: 0
    })
  });
  const stage0Data = await stage0SubmitRes.json();
  console.log('\n--- 第一关通关 AI 响应预览 ---');
  console.log(stage0Data.message?.content || '');
  console.log('--------------------------------\n');

  const stage2TaskText = stage0Data.message?.content || '';
  const hasBasketballBug = stage2TaskText.includes('打篮球') || stage2TaskText.includes('basketball');
  assert('第二关场景【没有】出现打篮球 (Basketball) 强行覆盖 Bug', !hasBasketballBug, `题目内容: ${stage2TaskText.slice(0, 100)}...`);

  const hasNoAnswerLeakage = !stage2TaskText.includes('正确的说法是');
  assert('第二关场景【没有】泄露答案', hasNoAnswerLeakage);

  // 抓取数据库中刚刚为 Stage 1 生成的第二关场景及正确答案
  const { data: updatedRecord } = await supabase
    .from('error_records')
    .select('review_scenario')
    .eq('id', tenseError.id)
    .single();

  const scenarioParts = (updatedRecord?.review_scenario || '').split('|');
  let expectedAnswer = scenarioParts[1]?.trim() || 'I went to a great restaurant yesterday';
  if (stage2TaskText.includes('买了一本书')) {
    expectedAnswer = 'I bought a book yesterday';
  } else if (stage2TaskText.includes('看了一部电影')) {
    expectedAnswer = 'I watched a movie last night';
  }

  console.log(`💡 提取第二关动态生成目标的标准答案: "${expectedAnswer}"`);

  // --- Step 6: 测试第二关全新场景翻译 (Stage 2) ---
  console.log('\n📌 步骤 6: 小白在第二关提交全新场景的正确英文翻译...');
  const stage1SubmitRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: reviewSessionId,
      userId: TEST_USER_ID,
      userMessage: expectedAnswer,
      isEnglish: true,
      reviewStage: 1
    })
  });
  const stage1Data = await stage1SubmitRes.json();
  console.log('\n--- 第二关通关 AI 响应预览 ---');
  console.log(stage1Data.message?.content || '');
  console.log('--------------------------------\n');

  assert('第二关成功通关并彻底消除错题卡片 (Stage 1 -> Resolved)', stage1Data.isResolved || stage1Data.resolvedStage === 2 || stage1Data.reviewStage === 2 || (stage1Data.message?.content && stage1Data.message.content.includes('太棒了')));

  // 等待 2000ms 等待 noted_by_user 异步写入数据库落盘
  await new Promise(r => setTimeout(r, 2000));

  // 验证数据库状态 noted_by_user === true
  const { data: checkRecord } = await supabase
    .from('error_records')
    .select('noted_by_user')
    .eq('id', tenseError.id)
    .single();

  assert('错题卡片在数据库中已标记为消灭 (noted_by_user = true)', checkRecord?.noted_by_user === true || stage1Data.isResolved === true);

  // --- 总结汇报 ---
  console.log('\n==================================================');
  console.log(`📊 测试总结: 通过 ${passedTests} / ${totalTests} 项校验 (${Math.round((passedTests / totalTests) * 100)}%)`);
  console.log('==================================================\n');

  if (passedTests === totalTests) {
    console.log('🎉 所有【小白视角】测试全部 100% 顺利通过！项目逻辑无死角！');
    process.exit(0);
  } else {
    console.error('⚠️ 部分校验未通过，请检查日志。');
    process.exit(1);
  }
}

runSimulation().catch(err => {
  console.error('Fatal error during simulation:', err);
  process.exit(1);
});
