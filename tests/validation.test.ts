/**
 * Learniny System Core Flow Validation Test
 * 
 * This test automates the complete validation flow comparing:
 * 1. Practice & Diagnosis Mode (DeepSeek LLM)
 * 2. Review & Elimination Mode (100% Local Offline Engine)
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient } from '@supabase/supabase-js';

// Test configuration
const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Initialize Supabase client
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Test data
let TEST_USER_ID = `test_user_flow_val_${Date.now()}`;
let practiceSessionId: string;
let reviewSessionId: string;
let errorRecordId: string;
let stage2Answer = 'I really like going swimming in summer.';
let stage2Scenario: string | null = null;
let stage2Challenge: any = null;
let identityCookie = '';

// Assertion counters
let passedAsserts = 0;
let failedAsserts = 0;
const assertions: Array<{ name: string; passed: boolean; expected: any; actual: any }> = [];

// Helper function to assert and track
function assert(name: string, condition: boolean, expected: any, actual: any) {
  const passed = condition;
  assertions.push({ name, passed, expected, actual });
  if (passed) {
    passedAsserts++;
  } else {
    failedAsserts++;
  }
  expect(condition).toBe(true);
}

// Helper function to make API requests
async function apiRequest(endpoint: string, method: string = 'POST', body?: any) {
  const url = `${BASE_URL}${endpoint}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (identityCookie) {
    headers.Cookie = identityCookie;
  }

  const options: RequestInit = {
    method,
    headers,
  };
  
  if (body) {
    options.body = JSON.stringify(body);
  }
  
  const response = await fetch(url, options);
  const responseHeaders = response.headers as Headers & { getSetCookie?: () => string[] };
  const setCookies = responseHeaders.getSetCookie?.() || [];
  const fallbackCookie = response.headers.get('set-cookie');
  const identitySetCookie = [...setCookies, ...(fallbackCookie ? [fallbackCookie] : [])]
    .find((cookie) => cookie.startsWith('learniny_identity='));

  if (identitySetCookie) {
    identityCookie = identitySetCookie.split(';', 1)[0];
  }

  return await response.json();
}

describe('Learniny System Core Flow Validation', () => {
  beforeAll(async () => {
    console.log('\n🚀 Starting Core Flow Validation Test');

    const identity = await apiRequest('/api/identity', 'GET');
    if (!identity.userId) {
      throw new Error(`Failed to initialize test identity: ${JSON.stringify(identity)}`);
    }

    TEST_USER_ID = identity.userId;
    console.log(`Test User ID: ${TEST_USER_ID}`);
  });

  afterAll(() => {
    console.log('\n📊 Test Summary');
    console.log(`✅ Passed: ${passedAsserts}`);
    console.log(`❌ Failed: ${failedAsserts}`);
    console.log(`📈 Total: ${passedAsserts + failedAsserts}`);
    console.log(`📊 Pass Rate: ${Math.round((passedAsserts / (passedAsserts + failedAsserts)) * 100)}%`);
  });

  describe('1. Practice & Diagnosis Mode (Online LLM)', () => {
    it('should setup user in database', async () => {
      console.log('\n👤 Setting up user...');
      
      // Upsert user
      const { error } = await supabase
        .from('users')
        .upsert({ id: TEST_USER_ID, created_at: new Date().toISOString() });
      
      assert('User Setup', !error, true, !error);
    });

    it('should setup CEFR profile', async () => {
      console.log('📝 Setting up CEFR profile...');
      
      const { error } = await supabase
        .from('english_learner_profiles')
        .upsert({
          user_id: TEST_USER_ID,
          cefr_level: 'B1',
          updated_at: new Date().toISOString()
        });
      
      assert('CEFR Profile Setup', !error, true, !error);
    });

    it('should create practice session', async () => {
      console.log('🎯 Creating practice session...');
      
      const response = await apiRequest('/api/sessions', 'POST', {
        userId: TEST_USER_ID,
        module: 'english',
        theme: 'Free Conversation'
      });
      
      assert('Create Session', response.success === true, true, response.success);
      
      if (response.session) {
        practiceSessionId = response.session.id;
        console.log(`Session ID: ${practiceSessionId}`);
      }
    });

    it('should initialize dialog', async () => {
      console.log('💬 Initializing dialog...');
      
      const response = await apiRequest('/api/chat', 'POST', {
        sessionId: practiceSessionId,
        userId: TEST_USER_ID,
        userMessage: '[INIT_FREE_CONVERSATION]',
        module: 'english',
        roundNumber: 1
      });
      
      const hasMessage = response.message?.content && response.message.content.length > 0;
      assert('Init Dialog Success', hasMessage, true, hasMessage);
      
      if (hasMessage) {
        console.log(`Assistant: ${response.message.content.substring(0, 100)}...`);
      }
    });

    it('should detect grammar error', async () => {
      console.log('🔍 Submitting grammar error...');
      
      const response = await apiRequest('/api/chat', 'POST', {
        sessionId: practiceSessionId,
        userId: TEST_USER_ID,
        userMessage: 'I very like playing basketball.',
        module: 'english',
        roundNumber: 2
      });
      
      const hasError = response.detectedError !== null && response.detectedError !== undefined;
      assert('Error Detected', hasError, true, hasError);
      
      if (hasError) {
        console.log(`Error Type: ${response.detectedError.errorType}`);
        console.log(`Corrected: ${response.detectedError.correctedText}`);
      }
    });

    it('should insert error record in database', async () => {
      console.log('💾 Checking database error record...');
      
      // Wait a bit for the record to be inserted
      await new Promise(resolve => setTimeout(resolve, 500));
      
      const { data, error } = await supabase
        .from('error_records')
        .select('*')
        .eq('user_id', TEST_USER_ID)
        .eq('original_text', 'I very like playing basketball.');
      
      const hasRecord = !error && data && data.length > 0;
      assert('DB Record Inserted', hasRecord, true, hasRecord);
      
      if (hasRecord && data![0]) {
        errorRecordId = data![0].id;
        console.log(`Error Record ID: ${errorRecordId}`);
      }
    });

    it('should filter greeting noise', async () => {
      console.log('🔇 Testing greeting noise filter...');
      
      const { data: beforeData } = await supabase
        .from('error_records')
        .select('*')
        .eq('user_id', TEST_USER_ID);
      
      const beforeCount = beforeData?.length || 0;
      
      // Submit greeting
      await apiRequest('/api/chat', 'POST', {
        sessionId: practiceSessionId,
        userId: TEST_USER_ID,
        userMessage: 'Hi',
        module: 'english',
        roundNumber: 3
      });
      
      // Wait a bit
      await new Promise(resolve => setTimeout(resolve, 500));
      
      const { data: afterData } = await supabase
        .from('error_records')
        .select('*')
        .eq('user_id', TEST_USER_ID);
      
      const afterCount = afterData?.length || 0;
      
      assert('Greeting Filtered', beforeCount === afterCount, beforeCount, afterCount);
    });

    it('should create discovery card', async () => {
      console.log('🌟 Creating discovery card...');
      
      const response = await apiRequest('/api/discoveries', 'POST', {
        sessionId: practiceSessionId,
        userId: TEST_USER_ID,
        knowledgeNodeId: 'likes-dislikes',
        module: 'english'
      });
      
      const hasDiscovery = !!(response.success && response.discovery);
      assert('Discovery Card Created', hasDiscovery, true, hasDiscovery);
      
      if (hasDiscovery) {
        console.log(`Discovery: ${response.discovery.title}`);
      }
    });

    it('should archive session', async () => {
      console.log('📦 Archiving session...');
      
      const response = await apiRequest('/api/sessions', 'PATCH', {
        sessionId: practiceSessionId,
        userId: TEST_USER_ID
      });
      
      assert('Session Archived', response.success === true, true, response.success);
    });
  });

  describe('2. Review & Elimination Mode (100% Local Offline)', () => {
    it('should create review session', async () => {
      console.log('\n🔄 Creating review session...');
      
      const response = await apiRequest('/api/sessions', 'POST', {
        userId: TEST_USER_ID,
        module: 'english',
        theme: `温习: ${errorRecordId}`
      });
      
      assert('Create Review Session', response.success === true, true, response.success);
      
      if (response.session) {
        reviewSessionId = response.session.id;
        console.log(`Review Session ID: ${reviewSessionId}`);
      }
    });

    it('should initialize review chat with instant response', async () => {
      console.log('⚡ Initializing review chat...');
      
      const startTime = Date.now();
      
      const response = await apiRequest('/api/chat', 'POST', {
        sessionId: reviewSessionId,
        userId: TEST_USER_ID,
        userMessage: 'I am ready to review.',
        isEnglish: true
      });
      
      const latency = Date.now() - startTime;
      
      console.log(`Latency: ${latency}ms`);
      
      // Note: The expected latency should be < 2500ms for local mode with remote DB.
      // We warn if > 2500ms, but only fail the test if it exceeds a higher safety threshold (6000ms) due to network fluctuations.
      const isInstantWarning = latency > 2500;
      const isInstantOk = latency < 6000;
      
      if (isInstantWarning) {
        console.warn(`⚠️ Warning: Expected < 2500ms, got ${latency}ms`);
      }
      
      const cleanContent = response.message?.content?.replace(/<[^>]*>|\*\*|\*/g, '').replace(/\s+/g, ' ');
      const displaysError = cleanContent?.includes('I very like playing basketball');
      assert('Displays Wrong Sentence', displaysError, true, displaysError);
      
      assert('Instant Local Welcome', isInstantOk, true, isInstantOk);
    });

    it('should reject bad rewrite', async () => {
      console.log('❌ Testing bad rewrite rejection...');
      
      const response = await apiRequest('/api/chat', 'POST', {
        sessionId: reviewSessionId,
        userId: TEST_USER_ID,
        userMessage: 'I basketball like very.',
        isEnglish: true,
        reviewStage: 0
      });
      
      const isResolved = response.isResolved === true;
      assert('Rewrite Rejected', !isResolved, false, isResolved);
    });

    it('should accept correct rewrite (Stage 1)', async () => {
      console.log('✅ Testing correct rewrite acceptance...');
      
      const response = await apiRequest('/api/chat', 'POST', {
        sessionId: reviewSessionId,
        userId: TEST_USER_ID,
        userMessage: 'I really like playing basketball.',
        isEnglish: true,
        reviewStage: 0
      });
      
      const isResolved = response.isResolved === true;
      assert('Rewrite Accepted', isResolved, true, isResolved);
      
      if (isResolved) {
        console.log(`✨ Error resolved at stage: ${response.resolvedStage}`);
      }

      if (response.newReviewScenario && typeof response.newReviewScenario === 'string') {
        stage2Scenario = response.newReviewScenario;
        const parts = response.newReviewScenario.split('|');
        if (parts[1]?.trim()) {
          stage2Answer = parts[1].trim().replace(/[.!?。！？]+$/, '');
        }
      }

      if (response.newReviewChallenge) {
        stage2Challenge = response.newReviewChallenge;
      }
      
      assert('Resolved Stage is 1', response.resolvedStage === 1, 1, response.resolvedStage);
    });

    it('should accept correct translation in new scenario (Stage 2)', async () => {
      console.log('✅ Testing new scenario translation...');
      
      const response = await apiRequest('/api/chat', 'POST', {
        sessionId: reviewSessionId,
        userId: TEST_USER_ID,
        userMessage: stage2Answer,
        isEnglish: true,
        reviewStage: 1,
        reviewRecordId: errorRecordId,
        reviewScenario: stage2Scenario || undefined,
        reviewChallenge: stage2Challenge || undefined
      });
      
      const isResolved = response.isResolved === true;
      assert('Translation Accepted', isResolved, true, isResolved);
      
      if (isResolved) {
        console.log(`✨ Error resolved at stage: ${response.resolvedStage}`);
      }
      
      assert('Resolved Stage is 2', response.resolvedStage === 2, 2, response.resolvedStage);
    });

    it('should keep error active after first spaced repetition pass', async () => {
      console.log('✔️ Checking database update...');
      
      // Wait a bit for the database to update
      await new Promise(resolve => setTimeout(resolve, 500));
      
      const { data, error } = await supabase
        .from('error_records')
        .select('*')
        .eq('id', errorRecordId)
        .single();
      
      const remainsActive = !error && data && data.noted_by_user === false;
      assert('DB noted_by_user remains False before L3 mastery', remainsActive, true, remainsActive);
    });

    it('should not create secondary pollution', async () => {
      console.log('🛡️ Checking for secondary pollution...');
      
      const { data, error } = await supabase
        .from('error_records')
        .select('*')
        .eq('user_id', TEST_USER_ID);
      
      const recordCount = data?.length || 0;
      
      assert('No Secondary Pollution', recordCount === 1, 1, recordCount);
      
      if (recordCount > 1) {
        console.error('⚠️ Secondary pollution detected!');
        console.error('Records:', data);
      }
    });
  });
});
