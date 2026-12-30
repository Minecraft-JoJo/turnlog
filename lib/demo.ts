import { dateKey, type Session } from "./sessions";

type Example = [time: string, project: string, title: string, users: number, answers: number, tools: number, running?: boolean];

// Fictional summaries only. The samples alternate by calendar day so that
// yesterday still matches what was displayed before midnight.
const samples: Example[][] = [
  [
    ["13:42", "LumiMD", "修复 Markdown 导出乱码问题", 5, 18, 24, true],
    ["13:18", "AI_teach", "优化课程详情页响应式布局", 3, 15, 16],
    ["12:56", "Turnlog", "会话统计面板设计与实现", 1, 16, 18, true],
    ["12:34", "LumiMD", "添加代码块一键复制功能", 4, 19, 21],
    ["12:05", "AI_test", "补充登录模块单元测试", 2, 14, 20],
    ["11:41", "AI_teach", "重构课件目录树组件", 6, 24, 32],
    ["11:17", "LumiMD", "修复预览区滚动同步偏移", 3, 15, 14],
    ["10:52", "Turnlog", "区分工具事件和完整回答", 4, 20, 22],
    ["10:28", "AI_test", "调整测试环境配置", 1, 1, 5],
    ["10:06", "AI_teach", "新增课程进度本地缓存", 3, 18, 23],
    ["09:35", "LumiMD", "优化文档首屏加载速度", 2, 16, 16],
    ["09:12", "Turnlog", "支持按项目筛选开发会话", 2, 15, 19],
  ],
  [
    ["21:35", "AI_teach", "课程搜索支持拼音匹配", 4, 17, 24, true],
    ["20:08", "AI_test", "处理边界日期的快照差异", 2, 4, 6, true],
    ["18:25", "LumiMD", "实现多文件拖放导入", 3, 16, 18],
    ["17:40", "Turnlog", "完善空列表与错误提示", 1, 15, 17],
    ["16:21", "LumiMD", "修复自动保存状态冲突", 5, 21, 26],
    ["15:04", "AI_teach", "作业批改结果导出为表格", 3, 15, 15],
    ["13:35", "AI_test", "整理端到端测试数据", 2, 13, 13],
    ["11:20", "LumiMD", "修正深色模式表格边框", 1, 2, 6],
    ["10:18", "Turnlog", "定义会话摘要字段", 2, 15, 18],
  ],
];

export function demoSessions(today: string): Session[] {
  const yesterday = dateKey(new Date(`${today}T12:00:00`), -1);
  return [today, yesterday].flatMap(day => {
    const ordinal = (Date.parse(day) - Date.parse("2026-12-30")) / 86_400_000;
    return samples[Math.abs(ordinal) % samples.length].map(
      ([time, project, title, users, answers, tools, running = false], index) => {
        const shell = index === 0 ? 2 : users >= 2 && index % 2 === 0 ? 1 : 0;
        const other = users >= 3 && index % 4 === 1 ? 1 : 0;
        return {
          id: `demo-${day}-${index}`, day, time, project, title, running,
          firstAt: new Date(`${day}T${time}:00`).getTime() - (12 + index * 3) * 60_000,
          users, manual: users - shell - other, shell, shellReturns: index % 4 === 0 ? Math.min(shell, 1) : 0,
          answers, finals: 1, tools,
        };
      },
    );
  });
}
