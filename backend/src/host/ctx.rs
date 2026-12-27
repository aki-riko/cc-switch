//! [`AppCtx`]：无 Tauri 的运行上下文。
//!
//! 构造链路对齐上游 `lib.rs` setup 中的托管状态初始化（已逐行读过，行号见各注释）：
//! `Database::init()` → `AppState::new(db)` → 各账号/技能管理器 manage(...)。
//! 与 Tauri 版的差异只在“数据来源”：数据目录由调用方给定，不调 `set_app_handle`
//! （proxy_service 内部本就是 `Option<AppHandle>`），不做 tray / deep-link /
//! auto-sync worker / panic hook 等 UI 侧初始化。

use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use crate::commands::{
    AgyAccountState, ClaudeAccountState, CodebuddyAccountState, CodexOAuthState, CopilotAuthState,
    QoderAuthState, SkillServiceState, WorkBuddyAccountState, XaiOAuthState,
};
use crate::services::desktop_app::DesktopApps;
use crate::store::AppState;

pub struct AppCtx {
    app_state: AppState,
    desktop_apps: DesktopApps,
    kimi_oauth: crate::services::kimi_oauth::KimiOAuthManager,
    qoder_auth: QoderAuthState,
    skill_service: SkillServiceState,
    copilot_auth: CopilotAuthState,
    codex_oauth: CodexOAuthState,
    xai_oauth: XaiOAuthState,
    agy_account: AgyAccountState,
    workbuddy_account: WorkBuddyAccountState,
    codebuddy_account: CodebuddyAccountState,
    claude_account: ClaudeAccountState,
    data_dir: PathBuf,
}

/// 全字段句柄克隆：各成员都是 Arc 包装或 Default 轻量结构，克隆后共享同一份状态。
impl Clone for AppCtx {
    fn clone(&self) -> Self {
        Self {
            app_state: self.app_state.clone(),
            desktop_apps: self.desktop_apps.clone(),
            kimi_oauth: crate::services::kimi_oauth::KimiOAuthManager::default(),
            qoder_auth: QoderAuthState::default(),
            skill_service: SkillServiceState(self.skill_service.0.clone()),
            copilot_auth: CopilotAuthState(self.copilot_auth.0.clone()),
            codex_oauth: CodexOAuthState(self.codex_oauth.0.clone()),
            xai_oauth: XaiOAuthState(self.xai_oauth.0.clone()),
            agy_account: AgyAccountState(self.agy_account.0.clone()),
            workbuddy_account: WorkBuddyAccountState(self.workbuddy_account.0.clone()),
            codebuddy_account: CodebuddyAccountState(self.codebuddy_account.0.clone()),
            claude_account: ClaudeAccountState(self.claude_account.0.clone()),
            data_dir: self.data_dir.clone(),
        }
    }
}

impl AppCtx {
    /// 全局单例。`dispatch` 是无 receivers 的入口，宿主只需构造一次；
    /// 重复调用复用第一次的结果（数据目录以首次为准）。
    pub fn global() -> AppCtx {
        static GLOBAL: OnceLock<AppCtx> = OnceLock::new();
        GLOBAL.get_or_init(AppCtx::bootstrap).clone()
    }

    /// 从给定数据目录构造（目录会被创建；库文件为其中的 `cc-switch.db`）。
    ///
    /// 注意：本 crate 的路径解析（`config::get_app_config_dir()`，即 `Database::init`
    /// 用的同一个函数）只看 `HOME`/`USERPROFILE`/`CC_SWITCH_TEST_HOME` 环境变量，
    /// 没有别的注入口（读 lib.rs setup 与 config.rs 确认）。调用前须让
    /// `CC_SWITCH_TEST_HOME`（或 HOME）指向 data_dir，否则这里会报错拒绝。
    pub fn from_data_dir(data_dir: impl AsRef<Path>) -> Result<Self, String> {
        let data_dir = data_dir.as_ref().to_path_buf();
        std::fs::create_dir_all(&data_dir)
            .map_err(|e| format!("创建数据目录失败 {}: {e}", data_dir.display()))?;

        // 对齐 lib.rs setup：Database::init（含 schema 迁移、外键、读缓存注册）。
        let db = Arc::new(
            crate::database::Database::init().map_err(|e| format!("数据库初始化失败: {e}"))?,
        );
        let resolved = crate::config::get_app_config_dir();
        if !paths_eq(&resolved, &data_dir) {
            return Err(format!(
                "数据目录不一致：config::get_app_config_dir()={}，传入 {}。\
                 请把 CC_SWITCH_TEST_HOME 指到数据目录后再构造。",
                resolved.display(),
                data_dir.display()
            ));
        }

        // lib.rs `let app_state = AppState::new(db);`（内部建 ProxyService/UsageCache/
        // Codex/Xai OAuth managers；set_app_handle 跳过——headless 支持 Option）。
        let app_state = AppState::new(db);

        // 以下对应 lib.rs 的 manage(...) 链，逐一在本地构造同型实例。
        let skill_service = SkillServiceState(Arc::new(crate::services::SkillService::new()));
        let copilot_auth = CopilotAuthState(Arc::new(tokio::sync::RwLock::new(
            crate::proxy::providers::copilot_auth::CopilotAuthManager::new(resolved.clone()),
        )));
        let codex_oauth = CodexOAuthState(app_state.codex_oauth_manager.clone());
        let xai_oauth = XaiOAuthState(app_state.xai_oauth_manager.clone());
        let agy_account = AgyAccountState(Arc::new(
            crate::services::agy_account::AgyAccountManager::new(resolved.clone()),
        ));
        let workbuddy_account = WorkBuddyAccountState(Arc::new(
            crate::services::workbuddy_account::WorkBuddyAccountManager::new(resolved.clone()),
        ));
        let codebuddy_account = CodebuddyAccountState(Arc::new(
            crate::services::codebuddy_account::CodebuddyAccountManager::new(resolved.clone()),
        ));
        let claude_account = ClaudeAccountState(Arc::new(
            crate::services::claude_account::ClaudeAccountManager::new(resolved.clone()),
        ));

        Ok(Self {
            app_state,
            desktop_apps: DesktopApps::default(),
            kimi_oauth: crate::services::kimi_oauth::KimiOAuthManager::default(),
            qoder_auth: QoderAuthState::default(),
            skill_service,
            copilot_auth,
            codex_oauth,
            xai_oauth,
            agy_account,
            workbuddy_account,
            codebuddy_account,
            claude_account,
            data_dir: resolved,
        })
    }

    /// 首次构造：数据目录按上游同款解析（`config::get_app_config_dir()`）。
    fn bootstrap() -> Self {
        match Self::from_data_dir(crate::config::get_app_config_dir()) {
            Ok(ctx) => ctx,
            Err(e) => panic!("AppCtx 初始化失败: {e}"),
        }
    }

    pub fn app_state(&self) -> &AppState {
        &self.app_state
    }
    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }
    pub fn desktop_apps(&self) -> &DesktopApps {
        &self.desktop_apps
    }
    pub fn kimi_oauth(&self) -> &crate::services::kimi_oauth::KimiOAuthManager {
        &self.kimi_oauth
    }
    pub fn qoder_auth(&self) -> &QoderAuthState {
        &self.qoder_auth
    }
    pub fn skill_service(&self) -> &SkillServiceState {
        &self.skill_service
    }
    pub fn copilot_auth(&self) -> &CopilotAuthState {
        &self.copilot_auth
    }
    pub fn codex_oauth(&self) -> &CodexOAuthState {
        &self.codex_oauth
    }
    pub fn xai_oauth(&self) -> &XaiOAuthState {
        &self.xai_oauth
    }
    pub fn agy_account(&self) -> &AgyAccountState {
        &self.agy_account
    }
    pub fn workbuddy_account(&self) -> &WorkBuddyAccountState {
        &self.workbuddy_account
    }
    pub fn codebuddy_account(&self) -> &CodebuddyAccountState {
        &self.codebuddy_account
    }
    pub fn claude_account(&self) -> &ClaudeAccountState {
        &self.claude_account
    }
}

fn paths_eq(a: &Path, b: &Path) -> bool {
    a == b || dunce::canonicalize(a).ok() == dunce::canonicalize(b).ok()
}