import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import openai from '../configs/openai';

const getParam = (param: string | string[] | undefined): string => {
  if (!param) throw new Error('Missing route parameter');
  return Array.isArray(param) ? param[0] : param;
};

/* ========================= MAKE REVISION ========================= */
export const makeRevision = async (req: Request, res: Response) => {
  const userId = req.userId;

  try {
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const projectId = getParam(req.params.projectId);
    const { message } = req.body;

    if (!message?.trim()) return res.status(400).json({ message: 'Please enter a valid prompt' });

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(401).json({ message: 'Unauthorized' });
    if (user.credits < 5) return res.status(403).json({ message: 'Add more credits to make changes' });

    const currentProject = await prisma.websiteProject.findUnique({
      where: { id: projectId, userId },
      include: { versions: true },
    });
    if (!currentProject) return res.status(404).json({ message: 'Project not found' });

    await prisma.conversation.create({
      data: { role: 'user', content: message, projectId },
    });

    await prisma.user.update({ where: { id: userId }, data: { credits: { decrement: 5 } } });

    // Enhance user prompt
    const promptEnhanceResponse = await openai.chat.completions.create({
      model: 'kwaipilot/kat-coder-pro:free',
      messages: [
        { role: 'system', content: `You are a prompt enhancement specialist. Enhance user's website request concisely.` },
        { role: 'user', content: `User's request: "${message}"` },
      ],
    });

    const enhancedPrompt = promptEnhanceResponse.choices[0].message.content || '';

    await prisma.conversation.create({
      data: { role: 'assistant', content: `I've enhanced your prompt to: "${enhancedPrompt}"`, projectId },
    });
    await prisma.conversation.create({
      data: { role: 'assistant', content: 'Now making changes to your website...', projectId },
    });

    // Generate website code
    const codeResponse = await openai.chat.completions.create({
      model: 'kwaipilot/kat-coder-pro:free',
      messages: [
        {
          role: 'system',
          content: `You are an expert web developer. Return ONLY complete standalone HTML code with Tailwind CSS.`,
        },
        { role: 'user', content: `Current code: "${currentProject.current_code}" User wants: "${enhancedPrompt}"` },
      ],
    });

    const code = codeResponse.choices[0].message.content || '';
    if (!code) {
      await prisma.user.update({ where: { id: userId }, data: { credits: { increment: 5 } } });
      return res.status(500).json({ message: 'Unable to generate code, try again' });
    }

    const cleanedCode = code.replace(/```[a-z]*\n?/gi, '').replace(/```$/g, '').trim();

    const version = await prisma.version.create({
      data: { code: cleanedCode, description: 'changes made', projectId },
    });

    await prisma.websiteProject.update({
      where: { id: projectId },
      data: { current_code: cleanedCode, current_version_index: version.id },
    });

    await prisma.conversation.create({
      data: { role: 'assistant', content: 'Changes made! You can now preview it', projectId },
    });

    res.json({ message: 'Changes made successfully' });
  } catch (error: any) {
    if (req.userId) {
      await prisma.user.update({ where: { id: req.userId }, data: { credits: { increment: 5 } } });
    }
    console.error(error);
    res.status(500).json({ message: error.message });
  }
};

/* ========================= ROLLBACK ========================= */
export const rollbackToVersion = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const projectId = getParam(req.params.projectId);
    const versionId = getParam(req.params.versionId);

    const project = await prisma.websiteProject.findUnique({ where: { id: projectId, userId }, include: { versions: true } });
    if (!project) return res.status(404).json({ message: 'Project not found' });

    const version = project.versions.find(v => v.id === versionId);
    if (!version) return res.status(404).json({ message: 'Version not found' });

    await prisma.websiteProject.update({
      where: { id: projectId },
      data: { current_code: version.code, current_version_index: version.id },
    });

    res.json({ message: 'Version rolled back successfully' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

/* ========================= DELETE PROJECT ========================= */
export const deleteProject = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const projectId = getParam(req.params.projectId);
    await prisma.websiteProject.deleteMany({ where: { id: projectId, userId } });

    res.json({ message: 'Project deleted successfully' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

/* ========================= GET PROJECT PREVIEW ========================= */
export const getProjectPreview = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const projectId = getParam(req.params.projectId);
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const project = await prisma.websiteProject.findUnique({
      where: { id: projectId, userId },
      include: { versions: true },
    });
    if (!project) return res.status(404).json({ message: 'Project not found' });

    res.json({ project });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

/* ========================= GET PUBLISHED PROJECTS ========================= */
export const getPublishedProjects = async (_req: Request, res: Response) => {
  try {
    const projects = await prisma.websiteProject.findMany({ where: { isPublished: true }, include: { user: true } });
    res.json({ projects });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

/* ========================= GET PROJECT BY ID ========================= */
export const getProjectById = async (req: Request, res: Response) => {
  try {
    const projectId = getParam(req.params.projectId);
    const project = await prisma.websiteProject.findUnique({ where: { id: projectId } });
    if (!project || !project.isPublished || !project.current_code) return res.status(404).json({ message: 'Project not found' });

    res.json({ code: project.current_code });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

/* ========================= SAVE PROJECT CODE ========================= */
export const saveProjectCode = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const projectId = getParam(req.params.projectId);
    const { code } = req.body;
    if (!code) return res.status(400).json({ message: 'Code is required' });

    const project = await prisma.websiteProject.findUnique({ where: { id: projectId, userId } });
    if (!project) return res.status(404).json({ message: 'Project not found' });

    await prisma.websiteProject.update({ where: { id: projectId }, data: { current_code: code, current_version_index: '' } });
    res.json({ message: 'Project saved successfully' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};
