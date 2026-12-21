import { Router, Request, Response } from 'express';
import { JvmExecutionService } from '../services/sandbox/JvmExecutionService';
import { ChallengeSubmissionRepository } from '../services/sandbox/ChallengeSubmissionRepository';
import { resolveEndpointMutationContract } from '../services/sandbox/MutationContractResolver';

export const sandboxRouter = Router();

// POST /api/sandbox/execute - Execute Java 21 code and test suite in isolated in-memory sandbox
sandboxRouter.post('/execute', async (req: Request, res: Response) => {
  try {
    const { challengeId, files, activePhase = 1 } = req.body;

    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ 
        success: false, 
        error: 'Массив файлов files обязателен и не должен быть пустым' 
      });
    }

    if (files.length > 20) {
      return res.status(400).json({ 
        success: false, 
        error: 'Превышен лимит файлов для песочницы (максимум 20 файлов)' 
      });
    }

    const result = await JvmExecutionService.execute({
      challengeId,
      files,
      activePhase
    });

    res.json(result);
  } catch (err: any) {
    console.error('Sandbox execution API error:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'Внутренняя ошибка сервиса песочницы'
    });
  }
});

// POST /api/sandbox/execute-mutation - Execute mutation test suite (Write-the-Tests Mode)
sandboxRouter.post('/execute-mutation', async (req: Request, res: Response) => {
  try {
    const { challengeId, files, mutants, requiredScore, gradingContract, timeoutMs } = req.body;

    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({
        isMutationRun: true,
        baselinePassed: false,
        error: 'MUTATION_FILES_REQUIRED'
      });
    }

    if (
      timeoutMs !== undefined &&
      (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000)
    ) {
      return res.status(400).json({
        isMutationRun: true,
        baselinePassed: false,
        error: 'TIMEOUT_MS_OUT_OF_RANGE'
      });
    }

    let manifest: ReturnType<typeof ChallengeSubmissionRepository.loadManifest> = undefined;
    if (typeof challengeId === 'string' && challengeId.trim().length > 0) {
      manifest = ChallengeSubmissionRepository.loadManifest(challengeId);
      if (!manifest) {
        return res.status(404).json({
          isMutationRun: true,
          baselinePassed: false,
          error: 'CHALLENGE_NOT_FOUND'
        });
      }
    }

    const resolved = resolveEndpointMutationContract(manifest, { mutants, requiredScore, gradingContract });
    if (resolved.conflict) {
      return res.status(400).json({
        isMutationRun: true,
        baselinePassed: false,
        error: 'CLIENT_CONTRACT_OVERRIDE_REJECTED'
      });
    }

    if (!Array.isArray(resolved.mutants) || resolved.mutants.length === 0) {
      return res.status(400).json({
        isMutationRun: true,
        baselinePassed: false,
        error: 'Массив мутантов mutants обязателен для режима мутационного тестирования'
      });
    }

    const result = await JvmExecutionService.executeMutation({
      challengeId,
      files,
      mutants: resolved.mutants,
      requiredScore: resolved.requiredScore,
      gradingContract: resolved.gradingContract,
      oracleDimensions: resolved.oracleDimensions,
      ...(typeof timeoutMs === 'number' ? { timeoutMs } : {})
    });

    res.json(result);
  } catch (err: any) {
    console.error('Sandbox mutation API error:', err);
    res.status(500).json({
      isMutationRun: true,
      baselinePassed: false,
      error: err.message || 'Внутренняя ошибка сервиса мутационного тестирования'
    });
  }
});

