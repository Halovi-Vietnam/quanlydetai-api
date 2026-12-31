/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| API Auth/Users (01), Admin/Catalogs (02), Notifications (03), Profile (04), Ideas (05)
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import ViewScopeService from '#services/view_scope_service'
import AuthController from '#controllers/auth_controller'
import UsersController from '#controllers/users_controller'
import AdminController from '#controllers/admin_controller'
import CatalogsController from '#controllers/catalogs_controller'
import NotificationsController from '#controllers/notifications_controller'
import ProfileController from '#controllers/profile_controller'
import ProfileLanguagesController from '#controllers/profile_languages_controller'
import ProfileAttachmentsController from '#controllers/profile_attachments_controller'
import PublicationsController from '#controllers/publications_controller'
import PublicationAuthorsController from '#controllers/publication_authors_controller'
import ProfilesController from '#controllers/profiles_controller'
import IdeasController from '#controllers/ideas_controller'
import IdeaExtensionsController from '#controllers/idea_extensions_controller'
import CouncilSessionsController from '#controllers/council_sessions_controller'
import SessionMembersController from '#controllers/session_members_controller'
import SessionIdeasController from '#controllers/session_ideas_controller'
import IdeaCouncilScoresController from '#controllers/idea_council_scores_controller'
import ProjectProposalsController from '#controllers/project_proposals_controller'
import ProjectProposalMembersController from '#controllers/project_proposal_members_controller'
import ProjectOutlinesController from '#controllers/project_outlines_controller'
import ProjectOutlineReviewsController from '#controllers/project_outline_reviews_controller'
import ProjectOutlineDefensesController from '#controllers/project_outline_defenses_controller'
import ProjectOutlineBudgetsController from '#controllers/project_outline_budgets_controller'
import ProjectOutlineApprovalsController from '#controllers/project_outline_approvals_controller'
import AdminContractTemplatesController from '#controllers/admin/contract_templates_controller'
import AdminSchoolOrgProfilesController from '#controllers/admin/school_org_profiles_controller'
import ProjectContractsController from '#controllers/project_contracts_controller'
import ProjectModule56Controller from '#controllers/project_module56_controller'
import CallForProposalsController from '#controllers/call_for_proposals_controller'
import ProposalRegistrationsController from '#controllers/proposal_registrations_controller'
import HomeController from '#controllers/home_controller'
import ExecutiveDashboardController from '#controllers/executive_dashboard_controller'
import KpisController from '#controllers/kpis_controller'
import AdminResearchOutputTypesController from '#controllers/admin/research_output_types_controller'
import AdminResearchOutputRulesController from '#controllers/admin/research_output_rules_controller'
import AdminDepartmentsController from '#controllers/admin/departments_controller'
import DepartmentsController from '#controllers/departments_controller'
import AdminFieldsController from '#controllers/admin/fields_controller'
import FieldsController from '#controllers/fields_controller'
import AdminSpecializationsController from '#controllers/admin/specializations_controller'
import SpecializationsController from '#controllers/specializations_controller'
import AdminCountriesController from '#controllers/admin/countries_controller'
import AdminBackupsController from '#controllers/admin/backups_controller'
import CountriesController from '#controllers/countries_controller'
import AdminUniversitiesController from '#controllers/admin/universities_controller'
import UniversitiesController from '#controllers/universities_controller'
import AdminStaffPositionsController from '#controllers/admin/staff_positions_controller'
import StaffPositionsController from '#controllers/staff_positions_controller'
import AdminProjectProcessTypesController from '#controllers/admin/project_process_types_controller'
import ProjectProcessTypesController from '#controllers/project_process_types_controller'
import ScientificProfileCatalogController from '#controllers/scientific_profile_catalog_controller'
import AdminRolesController from '#controllers/admin/roles_controller'
import AdminPermissionsController from '#controllers/admin/permissions_controller'
import AdminIamUsersController from '#controllers/admin/iam_users_controller'
import MeStaffProfileController from '#controllers/me_staff_profile_controller'
import AdminStaffsController from '#controllers/admin/staffs_controller'
import AdminStudentsController from '#controllers/admin/students_controller'
import AdminPublicationsController from '#controllers/admin/publications_controller'
import AdminPublicationAuthorsController from '#controllers/admin/publication_authors_controller'
import PublicProjectsController from '#controllers/public_projects_controller'
import path from 'node:path'
import { access } from 'node:fs/promises'
import app from '@adonisjs/core/services/app'
import { findAttachmentFilePath } from '#utils/upload_storage_helper'
import { findContractTemplateFilePath } from '#utils/contract_template_storage'
import { findGeneratedContractFilePath } from '#utils/docx_merge_helper'

// --- Auth (login, register không cần token)
router.post('/api/auth/login', [AuthController, 'login'])
router.post('/api/auth/register', [AuthController, 'register'])

// --- Cần đăng nhập: phục vụ file đính kèm hồ sơ theo /storage/profile-attachments/:filename
router.get('/storage/profile-attachments/:filename', async ({ params, response }) => {
  const filename = String(params.filename || '')
  if (!filename || filename !== path.basename(filename)) {
    return response.badRequest({ success: false, message: 'Tên file không hợp lệ.' })
  }

  try {
    const foundPath = await findAttachmentFilePath(filename)
    if (!foundPath) {
      return response.notFound({ success: false, message: 'Không tìm thấy file.' })
    }

    response.header('Content-Disposition', `inline; filename="${filename}"`)
    return response.download(foundPath)
  } catch {
    return response.notFound({ success: false, message: 'Không tìm thấy file.' })
  }
}).use(middleware.fileAuth())

// --- Cần đăng nhập: mẫu DOCX admin (hợp đồng / thanh lý / …) theo file_url
router.get('/storage/contract-templates/:filename', async ({ params, response }) => {
  const filename = String(params.filename || '')
  if (!filename || filename !== path.basename(filename)) {
    return response.badRequest({ success: false, message: 'Tên file không hợp lệ.' })
  }
  try {
    const foundPath = await findContractTemplateFilePath(filename)
    if (!foundPath) {
      return response.notFound({ success: false, message: 'Không tìm thấy file.' })
    }
    const lower = filename.toLowerCase()
    if (lower.endsWith('.docx')) {
      response.header(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    }
    return response.attachment(foundPath, filename)
  } catch {
    return response.notFound({ success: false, message: 'Không tìm thấy file.' })
  }
}).use(middleware.fileAuth())

// --- Cần đăng nhập: file DOCX sinh từ mẫu (QĐ thành lập HĐ, hợp đồng, …)
router.get('/storage/project-contracts/:filename', async ({ params, response }) => {
  const filename = String(params.filename || '')
  if (!filename || filename !== path.basename(filename)) {
    return response.badRequest({ success: false, message: 'Tên file không hợp lệ.' })
  }
  try {
    const foundPath = await findGeneratedContractFilePath(filename)
    if (!foundPath) {
      return response.notFound({ success: false, message: 'Không tìm thấy file.' })
    }
    const lower = filename.toLowerCase()
    if (lower.endsWith('.docx')) {
      response.header(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    }
    response.header('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`)
    return response.download(foundPath)
  } catch {
    return response.notFound({ success: false, message: 'Không tìm thấy file.' })
  }
}).use(middleware.fileAuth())

// --- Cần đăng nhập: biên bản phiên xét chọn (HTML UTF-8)
router.get('/uploads/selection-minutes/:filename', async ({ params, response }) => {
  const filename = String(params.filename || '')
  if (!filename || filename !== path.basename(filename) || !filename.endsWith('.html')) {
    return response.badRequest({ success: false, message: 'Tên file không hợp lệ.' })
  }
  const filePath = path.join(app.makePath('public'), 'uploads', 'selection-minutes', filename)
  try {
    await access(filePath)
    response.header('Content-Type', 'text/html; charset=utf-8')
    response.header('Content-Disposition', `inline; filename="${filename}"`)
    return response.download(filePath)
  } catch {
    return response.notFound({ success: false, message: 'Không tìm thấy biên bản.' })
  }
}).use(middleware.fileAuth())

// --- Cần đăng nhập: biên bản thẩm định thuyết minh BM.05b (HTML UTF-8)
router.get('/uploads/defense-minutes/:filename', async ({ params, response }) => {
  const filename = String(params.filename || '')
  if (!filename || filename !== path.basename(filename) || !filename.endsWith('.html')) {
    return response.badRequest({ success: false, message: 'Tên file không hợp lệ.' })
  }
  const filePath = path.join(app.makePath('public'), 'uploads', 'defense-minutes', filename)
  try {
    await access(filePath)
    response.header('Content-Type', 'text/html; charset=utf-8')
    response.header('Content-Disposition', `inline; filename="${filename}"`)
    return response.download(filePath)
  } catch {
    return response.notFound({ success: false, message: 'Không tìm thấy biên bản thẩm định.' })
  }
}).use(middleware.fileAuth())

// --- Auth (cần Bearer token)
router
  .group(() => {
    router.post('/logout', [AuthController, 'logout'])
    router.get('/me', [AuthController, 'me'])
  })
  .prefix('/api/auth')
  .middleware([middleware.auth()])

// --- Users (permission: user.view)
router
  .group(() => {
    router.get('/', [UsersController, 'index'])
    router.get('/:id', [UsersController, 'show'])
    router.post('/', [UsersController, 'store'])
    router.put('/:id', [UsersController, 'update'])
    router.delete('/:id', [UsersController, 'destroy'])
  })
  .prefix('/api/users')
  .middleware([middleware.auth(), middleware.permission('user.view')])

// --- Admin: configs & audit-logs (permission: user.view)
router
  .group(() => {
    router.get('/configs', [AdminController, 'configsIndex'])
    router.get('/configs/:key', [AdminController, 'configsShow'])
    router.put('/configs/:key', [AdminController, 'configsUpdate'])
    router.get('/audit-logs', [AdminController, 'auditLogsIndex'])
  })
  .prefix('/api/admin')
  .middleware([middleware.auth(), middleware.permission('user.view')])

// --- Admin: departments CRUD (permission-based)
router
  .group(() => {
    router
      .get('/', [AdminDepartmentsController, 'index'])
      .use(middleware.permission('department.view'))
    router
      .get('/:id', [AdminDepartmentsController, 'show'])
      .use(middleware.permission('department.view'))
    router
      .post('/', [AdminDepartmentsController, 'store'])
      .use(middleware.permission('department.create'))
    router
      .put('/:id', [AdminDepartmentsController, 'update'])
      .use(middleware.permission('department.update'))
    router
      .patch('/:id/status', [AdminDepartmentsController, 'changeStatus'])
      .use(middleware.permission('department.change_status'))
  })
  .prefix('/api/admin/departments')
  .use([middleware.auth()])

// --- Catalog đơn vị (đọc, chỉ cần đăng nhập)
router
  .group(() => {
    router.get('/options', [DepartmentsController, 'options'])
    router.get('/', [DepartmentsController, 'index'])
    router.get('/:id', [DepartmentsController, 'show'])
  })
  .prefix('/api/departments')
  .middleware([middleware.auth()])

// --- Admin: fields CRUD (danh mục lĩnh vực, permission-based)
router
  .group(() => {
    router.get('/', [AdminFieldsController, 'index']).use(middleware.permission('field.view'))
    router.get('/:id', [AdminFieldsController, 'show']).use(middleware.permission('field.view'))
    router.post('/', [AdminFieldsController, 'store']).use(middleware.permission('field.create'))
    router.put('/:id', [AdminFieldsController, 'update']).use(middleware.permission('field.update'))
    router
      .patch('/:id/status', [AdminFieldsController, 'changeStatus'])
      .use(middleware.permission('field.update'))
  })
  .prefix('/api/admin/fields')
  .use([middleware.auth()])

// --- Catalog lĩnh vực (đọc, chỉ cần đăng nhập)
router
  .group(() => {
    router.get('/options', [FieldsController, 'options'])
    router.get('/', [FieldsController, 'index'])
    router.get('/:id', [FieldsController, 'show'])
  })
  .prefix('/api/fields')
  .middleware([middleware.auth()])

// --- Admin: specializations CRUD (danh mục chuyên ngành, permission-based)
router
  .group(() => {
    router
      .get('/', [AdminSpecializationsController, 'index'])
      .use(middleware.permission('specialization.view'))
    router
      .get('/:id', [AdminSpecializationsController, 'show'])
      .use(middleware.permission('specialization.view'))
    router
      .post('/', [AdminSpecializationsController, 'store'])
      .use(middleware.permission('specialization.create'))
    router
      .put('/:id', [AdminSpecializationsController, 'update'])
      .use(middleware.permission('specialization.update'))
    router
      .patch('/:id/status', [AdminSpecializationsController, 'changeStatus'])
      .use(middleware.permission('specialization.update'))
  })
  .prefix('/api/admin/specializations')
  .use([middleware.auth()])

// --- Catalog chuyên ngành (đọc, chỉ cần đăng nhập)
router
  .group(() => {
    router.get('/options', [SpecializationsController, 'options'])
    router.get('/', [SpecializationsController, 'index'])
    router.get('/:id', [SpecializationsController, 'show'])
  })
  .prefix('/api/specializations')
  .middleware([middleware.auth()])

// --- Admin: danh mục quốc gia
router
  .group(() => {
    router
      .get('/', [AdminCountriesController, 'index'])
      .use(middleware.permission('country.view'))
    router
      .post('/', [AdminCountriesController, 'store'])
      .use(middleware.permission('country.create'))
    router
      .put('/:id', [AdminCountriesController, 'update'])
      .use(middleware.permission('country.update'))
    router
      .patch('/:id/status', [AdminCountriesController, 'changeStatus'])
      .use(middleware.permission('country.update'))
  })
  .prefix('/api/admin/countries')
  .use([middleware.auth()])

// Sao lưu / khôi phục — chỉ tài khoản có quyền *
router
  .group(() => {
    router.get('/', [AdminBackupsController, 'index'])
    router.post('/', [AdminBackupsController, 'store'])
    router.get('/file', [AdminBackupsController, 'download'])
    router.delete('/file', [AdminBackupsController, 'destroy'])
    router.post('/upload', [AdminBackupsController, 'upload'])
    router.post('/restore', [AdminBackupsController, 'restore'])
  })
  .prefix('/api/admin/backups')
  .use([middleware.auth(), middleware.permission('system_config.update')])

// --- Catalog quốc gia (đọc)
router
  .group(() => {
    router.get('/options', [CountriesController, 'options'])
  })
  .prefix('/api/countries')
  .middleware([middleware.auth()])

// --- Admin: danh mục trường đại học
router
  .group(() => {
    router
      .get('/', [AdminUniversitiesController, 'index'])
      .use(middleware.permission('university.view'))
    router
      .post('/', [AdminUniversitiesController, 'store'])
      .use(middleware.permission('university.create'))
    router
      .put('/:id', [AdminUniversitiesController, 'update'])
      .use(middleware.permission('university.update'))
    router
      .patch('/:id/status', [AdminUniversitiesController, 'changeStatus'])
      .use(middleware.permission('university.update'))
  })
  .prefix('/api/admin/universities')
  .use([middleware.auth()])

// --- Catalog trường đại học (đọc)
router
  .group(() => {
    router.get('/options', [UniversitiesController, 'options'])
  })
  .prefix('/api/universities')
  .middleware([middleware.auth()])

// --- Admin: danh mục chức vụ nhân sự
router
  .group(() => {
    router
      .get('/', [AdminStaffPositionsController, 'index'])
      .use(middleware.permission('staff_position.view'))
    router
      .get('/:id', [AdminStaffPositionsController, 'show'])
      .use(middleware.permission('staff_position.view'))
    router
      .post('/', [AdminStaffPositionsController, 'store'])
      .use(middleware.permission('staff_position.create'))
    router
      .put('/:id', [AdminStaffPositionsController, 'update'])
      .use(middleware.permission('staff_position.update'))
    router
      .patch('/:id/status', [AdminStaffPositionsController, 'changeStatus'])
      .use(middleware.permission('staff_position.update'))
  })
  .prefix('/api/admin/staff-positions')
  .use([middleware.auth()])

// --- Catalog chức vụ (đọc, chỉ cần đăng nhập)
router
  .group(() => {
    router.get('/options', [StaffPositionsController, 'options'])
    router.get('/', [StaffPositionsController, 'index'])
    router.get('/:id', [StaffPositionsController, 'show'])
  })
  .prefix('/api/staff-positions')
  .middleware([middleware.auth()])

// --- Admin: loại quy trình đề tài CRUD
router
  .group(() => {
    router
      .get('/', [AdminProjectProcessTypesController, 'index'])
      .use(middleware.permission('project_process_type.view'))
    router
      .get('/:id', [AdminProjectProcessTypesController, 'show'])
      .use(middleware.permission('project_process_type.view'))
    router
      .post('/', [AdminProjectProcessTypesController, 'store'])
      .use(middleware.permission('project_process_type.create'))
    router
      .put('/:id', [AdminProjectProcessTypesController, 'update'])
      .use(middleware.permission('project_process_type.update'))
    router
      .patch('/:id/status', [AdminProjectProcessTypesController, 'changeStatus'])
      .use(middleware.permission('project_process_type.update'))
  })
  .prefix('/api/admin/project-process-types')
  .use([middleware.auth()])

// --- Admin: mẫu hợp đồng BM.06 (US-05-01)
router
  .group(() => {
    router
      .get('/types', [AdminContractTemplatesController, 'types'])
      .use(middleware.permission('contract_template.view'))
    router
      .get('/variables', [AdminContractTemplatesController, 'variableCatalog'])
      .use(middleware.permission('contract_template.view'))
    router
      .get('/', [AdminContractTemplatesController, 'index'])
      .use(middleware.permission('contract_template.view'))
    router
      .get('/:id/download', [AdminContractTemplatesController, 'download'])
      .use(middleware.permission('contract_template.view'))
    router
      .get('/:id', [AdminContractTemplatesController, 'show'])
      .use(middleware.permission('contract_template.view'))
    router
      .post('/', [AdminContractTemplatesController, 'store'])
      .use(middleware.permission('contract_template.create'))
    router
      .put('/:id', [AdminContractTemplatesController, 'update'])
      .use(middleware.permission('contract_template.update'))
    router
      .patch('/:id/status', [AdminContractTemplatesController, 'changeStatus'])
      .use(middleware.permission('contract_template.update'))
    router
      .post('/:id/set-default', [AdminContractTemplatesController, 'setDefault'])
      .use(middleware.permission('contract_template.update'))
    router
      .delete('/:id', [AdminContractTemplatesController, 'destroy'])
      .use(middleware.permission('contract_template.delete'))
  })
  .prefix('/api/admin/contract-templates')
  // Bắt buộc auth trước permission — thiếu thì user=null → 401 → FE đá session
  .use([middleware.auth()])

// --- Admin: profile trường / Bên A (BM.06)
router
  .group(() => {
    router.get('/', [AdminSchoolOrgProfilesController, 'show'])
    router.put('/', [AdminSchoolOrgProfilesController, 'update'])
  })
  .prefix('/api/admin/school-profile')
  .use([middleware.auth()])

// --- Catalog loại quy trình đề tài (đọc, chỉ cần đăng nhập)
router
  .group(() => {
    router.get('/options', [ProjectProcessTypesController, 'options'])
    router.get('/', [ProjectProcessTypesController, 'index'])
    router.get('/:id', [ProjectProcessTypesController, 'show'])
  })
  .prefix('/api/project-process-types')
  .middleware([middleware.auth()])

// --- Admin: IAM Roles (permission-based)
router
  .group(() => {
    router
      .get('/', [AdminRolesController, 'index'])
      .use(middleware.permission('role.view'))
    router
      .get('/:id', [AdminRolesController, 'show'])
      .use(middleware.permission('role.view'))
    router
      .post('/', [AdminRolesController, 'store'])
      .use(middleware.permission('role.create'))
    router
      .put('/:id', [AdminRolesController, 'update'])
      .use(middleware.permission('role.update'))
    router
      .patch('/:id/status', [AdminRolesController, 'changeStatus'])
      .use(middleware.permission('role.update'))
    router
      .get('/:id/permissions', [AdminRolesController, 'permissions'])
      .use(middleware.permission('role.view'))
    router
      .put('/:id/permissions', [AdminRolesController, 'syncPermissions'])
      .use(middleware.permission('role.assign_permission'))
  })
  .prefix('/api/admin/roles')
  .use([middleware.auth()])

// --- Admin: IAM Permissions (permission-based)
router
  .group(() => {
    router
      .post('/sync-missing', [AdminPermissionsController, 'syncMissing'])
      .use(middleware.permission('permission.view'))
    router
      .get('/module-labels', [AdminPermissionsController, 'moduleLabels'])
      .use(middleware.permission('permission.view'))
    router
      .put('/module-labels/:code', [AdminPermissionsController, 'updateModuleLabel'])
      .use(middleware.permission('permission.view'))
    router
      .get('/all', [AdminPermissionsController, 'all'])
      .use(middleware.permission('permission.view'))
    router
      .get('/', [AdminPermissionsController, 'index'])
      .use(middleware.permission('permission.view'))
    router
      .get('/:id', [AdminPermissionsController, 'show'])
      .use(middleware.permission('permission.view'))
    router
      .post('/', [AdminPermissionsController, 'store'])
      .use(middleware.permission('permission.view'))
    router
      .put('/:id', [AdminPermissionsController, 'update'])
      .use(middleware.permission('permission.view'))
    router
      .patch('/:id/status', [AdminPermissionsController, 'changeStatus'])
      .use(middleware.permission('permission.view'))
  })
  .prefix('/api/admin/permissions')
  .use([middleware.auth()])

// --- Admin: IAM User management (permission-based)
router
  .group(() => {
    router
      .get('/', [AdminIamUsersController, 'index'])
      .use(middleware.permission('user.view'))
    router
      .get('/:id', [AdminIamUsersController, 'show'])
      .use(middleware.permission('user.view'))
    router
      .post('/', [AdminIamUsersController, 'store'])
      .use(middleware.permission('user.create'))
    router
      .put('/:id', [AdminIamUsersController, 'update'])
      .use(middleware.permission('user.update'))
    router
      .patch('/:id/status', [AdminIamUsersController, 'changeStatus'])
      .use(middleware.permission('user.change_status'))
    router
      .patch('/:id/reset-password', [AdminIamUsersController, 'resetPassword'])
      .use(middleware.permission('user.reset_password'))
    router
      .get('/:id/roles', [AdminIamUsersController, 'roles'])
      .use(middleware.permission('user.assign_role'))
    router
      .post('/:id/roles', [AdminIamUsersController, 'addRole'])
      .use(middleware.permission('user.assign_role'))
    router
      .put('/:id/roles', [AdminIamUsersController, 'assignRoles'])
      .use(middleware.permission('user.assign_role'))
    router
      .patch('/:id/roles/:assignmentId/status', [AdminIamUsersController, 'updateAssignmentStatus'])
      .use(middleware.permission('user.assign_role'))
    router
      .delete('/:id/roles/:assignmentId', [AdminIamUsersController, 'removeRole'])
      .use(middleware.permission('user.assign_role'))
  })
  .prefix('/api/admin/users')
  .use([middleware.auth()])

// --- Admin: danh mục nhân sự staffs (master)
router
  .group(() => {
    router
      .get('/', [AdminStaffsController, 'index'])
      .use(middleware.permission('department.view,personal_profile.view'))
    router
      .post('/', [AdminStaffsController, 'store'])
      .use(middleware.permission('personal_profile.create'))
    router
      .get('/import-template', [AdminStaffsController, 'importTemplate'])
      .use(middleware.permission('personal_profile.create'))
    router
      .post('/import', [AdminStaffsController, 'importExcel'])
      .use(middleware.permission('personal_profile.create'))
    router
      .get('/:id', [AdminStaffsController, 'show'])
      .use(middleware.permission('department.view,personal_profile.view'))
    router
      .put('/:id', [AdminStaffsController, 'update'])
      .use(middleware.permission('personal_profile.update'))
  })
  .prefix('/api/admin/staffs')
  .use([middleware.auth()])

// Quản lý danh sách Hồ sơ sinh viên (/admin/students)
router
  .group(() => {
    router
      .get('/', [AdminStudentsController, 'index'])
      .use(middleware.permission('department.view,personal_profile.view'))
    router
      .post('/', [AdminStudentsController, 'store'])
      .use(middleware.permission('personal_profile.create'))
    router
      .get('/:id', [AdminStudentsController, 'show'])
      .use(middleware.permission('department.view,personal_profile.view'))
    router
      .put('/:id', [AdminStudentsController, 'update'])
      .use(middleware.permission('personal_profile.update'))
    router
      .delete('/:id', [AdminStudentsController, 'destroy'])
      .use(middleware.permission('personal_profile.update'))
  })
  .prefix('/api/admin/students')
  .use([middleware.auth()])

// --- Lookup dùng chung (NCV / sinh viên) — chỉ cần đăng nhập
router
  .group(() => {
    router.get('/author-profiles', [ProfileController, 'authorProfilesLookup'])
    router.get('/author-profiles/:id', [ProfileController, 'authorProfilePrincipal'])
    router.get('/author-students', [ProfileController, 'authorStudentsLookup'])
  })
  .prefix('/api/lookup')
  .middleware([middleware.auth()])

// --- Admin: kết quả NCKH toàn hệ thống (permission: publication.*)
router
  .group(() => {
    router
      .get('/', [AdminPublicationsController, 'index'])
      .use(middleware.permission('publication.view'))
    router
      .get('/research-output-types/tree', [ProfileController, 'researchOutputTypesTree'])
      .use(middleware.permission('publication.view'))
    router
      .get('/:id/authors', [AdminPublicationAuthorsController, 'index'])
      .use(middleware.permission('publication.view'))
    router
      .put('/:id/authors', [AdminPublicationAuthorsController, 'update'])
      .use(middleware.permission('publication.update'))
    router
      .get('/:id', [AdminPublicationsController, 'show'])
      .use(middleware.permission('publication.view'))
    router
      .post('/', [AdminPublicationsController, 'store'])
      .use(middleware.permission('publication.create'))
    router
      .put('/:id', [AdminPublicationsController, 'update'])
      .use(middleware.permission('publication.update'))
    router
      .delete('/:id', [AdminPublicationsController, 'destroy'])
      .use(middleware.permission('publication.delete'))
    router
      .post('/:id/request-correction', [AdminPublicationsController, 'requestCorrection'])
      .use(middleware.permission('publication.review'))
    router
      .post('/:id/approve', [AdminPublicationsController, 'approve'])
      .use(middleware.permission('publication.approve'))
  })
  .prefix('/api/admin/publications')
  .use([middleware.auth()])

// --- Admin: catalogs CRUD (chỉ ADMIN)
router
  .group(() => {
    router.get('/', [CatalogsController, 'index'])
    router.get('/:id', [CatalogsController, 'show'])
    router.post('/', [CatalogsController, 'store'])
    router.put('/:id', [CatalogsController, 'update'])
    router.delete('/:id', [CatalogsController, 'destroy'])
  })
  .prefix('/api/admin/catalogs')
  .middleware([middleware.auth(), middleware.permission('department.view')])

// --- Admin: loại kết quả NCKH (permission: department.view)
router
  .group(() => {
    router.get('/research-output-types/tree', [AdminResearchOutputTypesController, 'tree'])
    router.post('/research-output-types', [AdminResearchOutputTypesController, 'store'])
    router.get('/research-output-types/:id/rule', [AdminResearchOutputRulesController, 'show'])
    router.put('/research-output-types/:id/rule', [AdminResearchOutputRulesController, 'upsert'])
    router.put('/research-output-types/:id/move', [AdminResearchOutputTypesController, 'move'])
    router.delete('/research-output-types/:id', [AdminResearchOutputTypesController, 'destroy'])
    router.put('/research-output-types/:id', [AdminResearchOutputTypesController, 'update'])
  })
  .prefix('/api/admin')
  .middleware([middleware.auth(), middleware.permission('department.view')])

// --- Catalogs public: lấy theo type (không cần auth)
router.get('/api/catalogs/by-type/:type', [CatalogsController, 'byType'])

// --- Cổng tra cứu đề tài công khai (không yêu cầu JWT, ẩn SĐT/Email/CCCD)
router.get('/api/public/projects', [PublicProjectsController, 'index'])
router.get('/api/public/projects/:id', [PublicProjectsController, 'show'])

// --- Catalog hồ sơ khoa học: học vị / học hàm (chỉ cần đăng nhập)
router
  .group(() => {
    router.get('/options', [ScientificProfileCatalogController, 'options'])
    router.get('/degrees/options', [ScientificProfileCatalogController, 'degreeOptions'])
    router.get('/academic-titles/options', [
      ScientificProfileCatalogController,
      'academicTitleOptions',
    ])
  })
  .prefix('/api/catalog/scientific-profile')
  .middleware([middleware.auth()])

// --- Notifications (user đăng nhập: danh sách, đánh dấu đọc, xóa)
router
  .group(() => {
    router.get('/', [NotificationsController, 'index'])
    router.get('/unread-count', [NotificationsController, 'unreadCount'])
    router.put('/read-all', [NotificationsController, 'markAllRead'])
    router.delete('/clear-all', [NotificationsController, 'clearAll'])
    router.put('/:id/read', [NotificationsController, 'markRead'])
    router.delete('/:id', [NotificationsController, 'destroy'])
  })
  .prefix('/api/notifications')
  .middleware([middleware.auth()])

// --- Danh mục cơ quan công tác ĐHĐN (key + value)
router
  .get('/api/profile/udn-affiliation-units', [ProfileController, 'udnAffiliationUnits'])
  .middleware([middleware.auth()])

// --- Hồ sơ khoa học của bản thân (NCV)
router
  .group(() => {
    router.get('/', [ProfileController, 'me'])
    router.get('/suggestions', [ProfileController, 'suggestions'])
    router.get('/openalex/publication-drafts', [ProfileController, 'openAlexPublicationDrafts'])
    router.get('/research-output-types/tree', [ProfileController, 'researchOutputTypesTree'])
    router.post('/', [ProfileController, 'storeMe'])
    router.put('/', [ProfileController, 'updateMe'])
    router.post('/submit', [ProfileController, 'submitMe'])
    router.get('/languages', [ProfileLanguagesController, 'index'])
    router.post('/languages', [ProfileLanguagesController, 'store'])
    router.put('/languages/:id', [ProfileLanguagesController, 'update'])
    router.delete('/languages/:id', [ProfileLanguagesController, 'destroy'])
    router.get('/attachments', [ProfileAttachmentsController, 'index'])
    router.post('/attachments', [ProfileAttachmentsController, 'store'])
    router.delete('/attachments/:id', [ProfileAttachmentsController, 'destroy'])
    router.get('/publications', [PublicationsController, 'index'])
    router.post('/publications', [PublicationsController, 'store'])
    router.put('/publications/:id', [PublicationsController, 'update'])
    router.delete('/publications/:id', [PublicationsController, 'destroy'])
    router.get('/publications/:id/authors', [PublicationAuthorsController, 'index'])
    router.put('/publications/:id/authors', [PublicationAuthorsController, 'update'])
  })
  .prefix('/api/profile/me')
  .middleware([middleware.auth(), middleware.personalWorkspace()])

// --- Hồ sơ nhân sự của user đang đăng nhập (bảng staffs)
router
  .group(() => {
    router.get('/', [MeStaffProfileController, 'show'])
    router.put('/', [MeStaffProfileController, 'update'])
  })
  .prefix('/api/me/staff-profile')
  .middleware([middleware.auth(), middleware.personalWorkspace()])

// --- Alias không có /api (một số FE đang gọi /profile/me)
router
  .group(() => {
    router.get('/', [ProfileController, 'me'])
    router.get('/suggestions', [ProfileController, 'suggestions'])
    router.get('/openalex/publication-drafts', [ProfileController, 'openAlexPublicationDrafts'])
    router.get('/research-output-types/tree', [ProfileController, 'researchOutputTypesTree'])
    router.post('/', [ProfileController, 'storeMe'])
    router.put('/', [ProfileController, 'updateMe'])
    router.post('/submit', [ProfileController, 'submitMe'])
    router.get('/languages', [ProfileLanguagesController, 'index'])
    router.post('/languages', [ProfileLanguagesController, 'store'])
    router.put('/languages/:id', [ProfileLanguagesController, 'update'])
    router.delete('/languages/:id', [ProfileLanguagesController, 'destroy'])
    router.get('/attachments', [ProfileAttachmentsController, 'index'])
    router.post('/attachments', [ProfileAttachmentsController, 'store'])
    router.delete('/attachments/:id', [ProfileAttachmentsController, 'destroy'])
    router.get('/publications', [PublicationsController, 'index'])
    router.post('/publications', [PublicationsController, 'store'])
    router.put('/publications/:id', [PublicationsController, 'update'])
    router.delete('/publications/:id', [PublicationsController, 'destroy'])
    router.get('/publications/:id/authors', [PublicationAuthorsController, 'index'])
    router.put('/publications/:id/authors', [PublicationAuthorsController, 'update'])
  })
  .prefix('/profile/me')
  .middleware([middleware.auth(), middleware.personalWorkspace()])

// --- Upload alias (để FE dùng POST /api/uploads)
router.post('/api/uploads', [ProfileAttachmentsController, 'store']).middleware([middleware.auth()])

// --- Danh sách hồ sơ + verify (permission: profile.view_all, profile.verify)
router
  .group(() => {
    router.get('/', [ProfilesController, 'index'])
    router.get('/:id/publications/:pubId/authors', [ProfilesController, 'profilePublicationAuthors']).use(ViewScopeService.chan('xemDuocHoSo'))
    router.get('/:id/publications', [ProfilesController, 'profilePublications']).use(ViewScopeService.chan('xemDuocHoSo'))
    router.get('/:id', [ProfilesController, 'show']).use(ViewScopeService.chan('xemDuocHoSo'))
    router.post('/:id/verify', [ProfilesController, 'verify']).use(middleware.permission('profile.verify'))
    router
      .post('/:id/request-more-info', [ProfilesController, 'requestMoreInfo'])
      .use(middleware.permission('profile.verify'))
    router.get('/:id/verify-logs', [ProfilesController, 'verifyLogs']).use(ViewScopeService.chan('xemDuocHoSo'))
  })
  .prefix('/api/profiles')
  .middleware([middleware.auth(), middleware.permission('profile.view_all,profile.verify,profile.view_department,council.score')])

// --- Ngân hàng ý tưởng (Ideas)
router
  .group(() => {
    router.get('/', [IdeasController, 'index']).use(middleware.permission('idea.view'))
    router.get('/my', [IdeasController, 'myIndex']).middleware([middleware.personalWorkspace()])
    router.get('/export-order-excel', [IdeaExtensionsController, 'exportOrderExcel']).use(middleware.permission('idea.review,idea.approve'))
    router.get('/:id', [IdeasController, 'show']).use(middleware.permission('idea.view,council.score'))
    router
      .post('/', [IdeasController, 'store'])
      .middleware([middleware.personalWorkspace(), middleware.permission('idea.create')])
    router.put('/:id', [IdeasController, 'update']).use(middleware.permission('idea.update'))
    router.delete('/:id', [IdeasController, 'destroy']).use(middleware.permission('idea.delete'))
    router.post('/:id/submit', [IdeasController, 'submit']).use(middleware.permission('idea.submit'))
    router.post('/:id/receive', [IdeasController, 'receive'])
    router.post('/:id/approve-internal', [IdeasController, 'approveInternal'])
    router.post('/:id/propose-order', [IdeasController, 'proposeOrder'])
    router.post('/:id/approve-order', [IdeasController, 'approveOrder'])
    router.post('/:id/reject', [IdeasController, 'reject'])
    router.post('/:id/create-project', [IdeasController, 'createProject'])
    router.post('/:id/invite-outline', [IdeaExtensionsController, 'inviteOutline'])
    router.patch('/:id/kanban-status', [IdeaExtensionsController, 'kanbanStatus'])
    router.get('/:id/comments', [IdeaExtensionsController, 'listComments']).use(middleware.permission('idea.view,council.score'))
    router.post('/:id/comments', [IdeaExtensionsController, 'createComment']).use(middleware.permission('idea.view,council.score'))
    router.delete('/:id/comments/:commentId', [IdeaExtensionsController, 'deleteComment'])
    router.put('/:id/council-result', [IdeasController, 'councilResult']).use(middleware.permission('council.create,council.update'))
  })
  .prefix('/api/ideas')
  .middleware([middleware.auth()])

// --- Hội đồng chấm điểm ý tưởng (Council Sessions)
router
  .group(() => {
    router.get('/', [CouncilSessionsController, 'index'])
    router.post('/', [CouncilSessionsController, 'store'])
    router.get('/:id', [CouncilSessionsController, 'show']).use(ViewScopeService.chan('xemDuocPhien'))
    router.put('/:id', [CouncilSessionsController, 'update'])
    router.post('/:id/open', [CouncilSessionsController, 'open'])
    router.post('/:id/close', [CouncilSessionsController, 'close'])
    router.post('/:id/publish', [CouncilSessionsController, 'publish'])
    router.get('/:id/available-members', [SessionMembersController, 'availableMembers']).use(middleware.permission('council.create,council.update'))
    router.get('/:id/members', [SessionMembersController, 'index']).use(ViewScopeService.chan('xemDuocPhien'))
    router.post('/:id/members', [SessionMembersController, 'store'])
    router.delete('/:id/members/:memberId', [SessionMembersController, 'destroy'])
    router.get('/:id/available-ideas', [SessionIdeasController, 'availableIdeas']).use(middleware.permission('council.create,council.update'))
    router.get('/:id/ideas', [SessionIdeasController, 'index']).use(ViewScopeService.chan('xemDuocPhien'))
    router.post('/:id/ideas', [SessionIdeasController, 'store'])
    router.delete('/:id/ideas/:sessionIdeaId', [SessionIdeasController, 'destroy'])
    router.get('/:sessionId/ideas/:ideaId/my-score', [IdeaCouncilScoresController, 'myScore'])
    router.post('/:sessionId/ideas/:ideaId/score', [IdeaCouncilScoresController, 'saveScore'])
    router.post('/:sessionId/ideas/:ideaId/submit', [IdeaCouncilScoresController, 'submitMyScore'])
    router.post('/:sessionId/scores/:scoreId/submit', [IdeaCouncilScoresController, 'submitScore'])
    router.get('/:sessionId/ideas/:ideaId/scores', [IdeaCouncilScoresController, 'listScores'])
    router.get('/:sessionId/ideas/:ideaId/result', [IdeaCouncilScoresController, 'result']).use(ViewScopeService.chan('xemDuocPhien', 'sessionId'))
    router.get('/:sessionId/results', [IdeaCouncilScoresController, 'results']).use(ViewScopeService.chan('xemDuocPhien', 'sessionId'))
    router.get('/:sessionId/stats', [IdeaCouncilScoresController, 'stats']).use(ViewScopeService.chan('xemDuocPhien', 'sessionId'))
  })
  .prefix('/api/council-sessions')
  .middleware([middleware.auth()])

// --- Thông báo tuyển chọn đề tài (CFP)
router
  .group(() => {
    // Static paths trước /:id
    router
      .get('/published', [CallForProposalsController, 'published'])
      .use(middleware.permission('cfp.view'))
    router
      .get('/published/:id', [CallForProposalsController, 'publishedShow'])
      .use(middleware.permission('cfp.view'))
    router
      .get('/active-period', [CallForProposalsController, 'activePeriod'])
      .use(middleware.permission('cfp.view,project.create,project.submit,project.view'))
    router.get('/', [CallForProposalsController, 'index']).use(middleware.permission('cfp.view'))
    router
      .get('/proposal-candidates', [CallForProposalsController, 'proposalCandidatesByTypes'])
      .use(middleware.permission('cfp.create,cfp.update'))
    router.get('/:id/audits', [CallForProposalsController, 'audits']).use(middleware.permission('cfp.view')).use(ViewScopeService.chan('xemDuocThongBao'))
    router
      .get('/:id/proposals', [CallForProposalsController, 'proposals'])
      .use(middleware.permission('cfp.view')).use(ViewScopeService.chan('xemDuocThongBao'))
    router
      .get('/:id/notice-view', [CallForProposalsController, 'noticeView'])
      .use(middleware.permission('cfp.view,cfp.update,cfp.create')).use(ViewScopeService.chan('xemDuocThongBao'))
    router
      .get('/:id/notice-preview', [CallForProposalsController, 'noticePreview'])
      .use(middleware.permission('cfp.view,cfp.update,cfp.create')).use(ViewScopeService.chan('xemDuocThongBao'))
    router
      .get('/:id/notice-file', [CallForProposalsController, 'noticeFile'])
      .use(middleware.permission('cfp.view,cfp.update,cfp.create')).use(ViewScopeService.chan('xemDuocThongBao'))
    router
      .get('/:id/proposal-candidates', [CallForProposalsController, 'proposalCandidates'])
      .use(middleware.permission('cfp.update'))
    router
      .post('/:id/proposals/detach', [CallForProposalsController, 'detachProposals'])
      .use(middleware.permission('cfp.update'))
    router
      .post('/:id/proposals', [CallForProposalsController, 'attachProposals'])
      .use(middleware.permission('cfp.update'))
    router.get('/:id', [CallForProposalsController, 'show']).use(middleware.permission('cfp.view'))
    router.post('/', [CallForProposalsController, 'store']).use(middleware.permission('cfp.create'))
    router.put('/:id', [CallForProposalsController, 'update']).use(middleware.permission('cfp.update'))
    router.post('/:id/submit', [CallForProposalsController, 'submit']).use(middleware.permission('cfp.submit'))
    router
      .post('/:id/head-approve', [CallForProposalsController, 'headApprove'])
      .use(middleware.permission('cfp.approve'))
    router.post('/:id/approve', [CallForProposalsController, 'approve']).use(middleware.permission('cfp.approve'))
    router.post('/:id/return', [CallForProposalsController, 'return']).use(middleware.permission('cfp.approve'))
    router.post('/:id/publish', [CallForProposalsController, 'publish']).use(middleware.permission('cfp.publish'))
    router.post('/:id/extend', [CallForProposalsController, 'extend']).use(middleware.permission('cfp.extend'))
    router.post('/:id/close', [CallForProposalsController, 'close']).use(middleware.permission('cfp.close'))
  })
  .prefix('/api/call-for-proposals')
  .middleware([middleware.auth()])

// --- Đăng ký đề xuất đề tài (Project Proposals)
router
  .group(() => {
    router.get('/pending-unit-count', [ProjectProposalsController, 'pendingUnitCount'])
    router.get('/', [ProjectProposalsController, 'index'])
    router.get('/:id/audits', [ProjectProposalsController, 'audits']).use(ViewScopeService.chan('xemDuocDeXuat'))
    router.get('/:id/members', [ProjectProposalMembersController, 'index']).use(ViewScopeService.chan('xemDuocDeXuat'))
    router.put('/:id/members', [ProjectProposalMembersController, 'update']).use(middleware.permission('project.update'))
    router.get('/:id', [ProjectProposalsController, 'show']).use(ViewScopeService.chan('xemDuocDeXuat'))
    router.post('/', [ProjectProposalsController, 'store']).use(middleware.permission('project.create'))
    router.put('/:id', [ProjectProposalsController, 'update']).use(middleware.permission('project.update'))
    router.delete('/:id', [ProjectProposalsController, 'destroy']).use(middleware.permission('project.update'))
    router.post('/:id/submit', [ProjectProposalsController, 'submit']).use(middleware.permission('project.submit'))
    router.post('/:id/withdraw', [ProjectProposalsController, 'withdraw']).use(middleware.permission('project.update'))
    router.post('/:id/unit-review', [ProjectProposalsController, 'unitReview'])
    router.post('/:id/unit-return', [ProjectProposalsController, 'unitReturn'])
    router.post('/:id/mark-valid', [ProjectProposalsController, 'markValid'])
    router.post('/:id/request-supplement', [ProjectProposalsController, 'requestSupplement'])
    router.post('/:id/reject-by-pkh', [ProjectProposalsController, 'rejectByPkh'])
    router.post('/:id/resubmit-to-pkh', [ProjectProposalsController, 'resubmitToPkh']).use(middleware.permission('project.submit'))
    router.post('/:id/submit-council-adjustment', [
      ProjectProposalsController,
      'submitCouncilAdjustment',
    ]).use(middleware.permission('project.submit'))
    router.get('/:id/adjustment-versions', [ProjectProposalsController, 'adjustmentVersions'])
    router.post('/:id/extend-adjustment', [ProjectProposalsController, 'extendAdjustment'])
  })
  .prefix('/api/project-proposals')
  .middleware([middleware.auth()])

// Hồ sơ đăng ký thực hiện nhiệm vụ trong thông báo
router
  .group(() => {
    router.get('/context', [ProposalRegistrationsController, 'context']).use(middleware.permission('project.create'))
    router.get('/pending-count', [ProposalRegistrationsController, 'pendingCount'])
    router.get('/pending', [ProposalRegistrationsController, 'pending'])
    router.get('/pkh-pending', [ProposalRegistrationsController, 'pkhPending'])
    router.get('/pkh-tasks', [ProposalRegistrationsController, 'pkhTasks'])
    router.get('/pkh-tasks/:proposalId', [ProposalRegistrationsController, 'pkhTaskShow'])
    router.post('/pkh-tasks/:proposalId/accept', [ProposalRegistrationsController, 'pkhAccept'])
    router.post('/pkh-tasks/:proposalId/assign', [ProposalRegistrationsController, 'pkhAssign'])
    router.post('/pkh-tasks/:proposalId/close', [ProposalRegistrationsController, 'pkhClose'])
    router.get('/:id', [ProposalRegistrationsController, 'show'])
    router.post('/:id/confirm', [ProposalRegistrationsController, 'confirm'])
    router.post('/:id/return', [ProposalRegistrationsController, 'returnToDraft'])
    router.patch('/:id/pkh-reason', [ProposalRegistrationsController, 'pkhReason'])
    router.post('/', [ProposalRegistrationsController, 'store']).use(middleware.permission('project.create'))
  })
  .prefix('/api/proposal-registrations')
  .middleware([middleware.auth()])

// --- Thuyết minh chi tiết (US-04-01). API phản biện kín / phiên xét chọn đã gỡ tạm cùng menu rác.
router
  .group(() => {
    router.get('/eligible', [ProjectOutlinesController, 'eligible'])
    router.get('/', [ProjectOutlinesController, 'index'])
    router
      .post('/from-proposal/:proposalId', [ProjectOutlinesController, 'fromProposal'])
      .use(middleware.permission('project.outline_manage'))
    // Còn dùng ở thẩm định / triển khai để chọn người
    router.get('/:id/available-reviewers', [ProjectOutlineReviewsController, 'availableReviewers'])
    router.get('/:id/revision-context', [ProjectOutlinesController, 'revisionContext'])
    router.get('/:id/versions', [ProjectOutlinesController, 'versions'])
    router.get('/:id/revision-diff', [ProjectOutlinesController, 'revisionDiff'])
    router.get('/:id/export-docx', [ProjectOutlinesController, 'exportDocx'])
    router.post('/:id/submit-revision', [ProjectOutlinesController, 'submitRevision']).use(middleware.permission('project.outline_manage'))
    router.post('/:id/revision-council', [ProjectOutlinesController, 'revisionCouncil'])
    router.post('/:id/revision-pkh', [ProjectOutlinesController, 'revisionPkh'])
    router.post('/:id/revision-bgh', [ProjectOutlinesController, 'revisionBgh'])
    router.post('/:id/extend-revision-deadline', [ProjectOutlinesController, 'extendRevisionDeadline'])
    router.get('/:id', [ProjectOutlinesController, 'show'])
    router.put('/:id', [ProjectOutlinesController, 'update']).use(middleware.permission('project.outline_manage'))
    router.post('/:id/submit', [ProjectOutlinesController, 'submit']).use(middleware.permission('project.outline_manage'))
    router.post('/:id/withdraw', [ProjectOutlinesController, 'withdraw']).use(middleware.permission('project.outline_manage'))
    router.post('/:id/reopen-draft', [ProjectOutlinesController, 'reopenDraft'])
  })
  .prefix('/api/project-outlines')
  .middleware([middleware.auth()])

// --- Tổ chức bảo vệ thuyết minh (US-04-04)
router
  .group(() => {
    router.get('/eligible', [ProjectOutlineDefensesController, 'eligible'])
    router.get('/council-candidates', [ProjectOutlineDefensesController, 'councilCandidates'])
    router.get('/', [ProjectOutlineDefensesController, 'index'])
    router.post('/', [ProjectOutlineDefensesController, 'store'])
    router.get('/my-tasks', [ProjectOutlineDefensesController, 'myTasks'])
    router.get('/score-sheets/:sheetId', [ProjectOutlineDefensesController, 'showScoreSheet'])
    router.put('/score-sheets/:sheetId', [ProjectOutlineDefensesController, 'saveScoreSheet'])
    router.get('/:id/available-members', [ProjectOutlineDefensesController, 'availableMembers'])
    router.get('/:id/score-progress', [ProjectOutlineDefensesController, 'scoreProgress'])
    router.get('/:id', [ProjectOutlineDefensesController, 'show'])
    router.put('/:id', [ProjectOutlineDefensesController, 'update'])
    router.post('/:id/submit-bgh', [ProjectOutlineDefensesController, 'submitBgh'])
    router.post('/:id/bgh-sign', [ProjectOutlineDefensesController, 'bghSign'])
    router.post('/:id/publish', [ProjectOutlineDefensesController, 'publish'])
    router.post('/:id/remind/:memberId', [ProjectOutlineDefensesController, 'remind'])
    router.post('/:id/cancel', [ProjectOutlineDefensesController, 'cancel'])
    router.post('/:id/open-early-meeting', [ProjectOutlineDefensesController, 'openEarlyMeeting'])
    router.get('/:id/minutes', [ProjectOutlineDefensesController, 'minutesContext'])
    router.put('/:id/minutes', [ProjectOutlineDefensesController, 'saveMinutes'])
    router.post('/:id/reopen-minutes', [ProjectOutlineDefensesController, 'reopenMinutes'])
    router.post('/:id/finalize', [ProjectOutlineDefensesController, 'finalize'])
  })
  .prefix('/api/project-outline-defenses')
  .middleware([middleware.auth()])

// --- Xác nhận kinh phí (US-04-06 đã ngừng)
router
  .group(() => {
    router.get('/', [ProjectOutlineBudgetsController, 'index'])
    router.get('/:outlineId', [ProjectOutlineBudgetsController, 'show'])
    router.post('/:outlineId/pkh-propose', [ProjectOutlineBudgetsController, 'pkhPropose'])
    router.post('/:outlineId/tc-action', [ProjectOutlineBudgetsController, 'tcAction'])
    router.post('/:outlineId/ld-decide', [ProjectOutlineBudgetsController, 'ldDecide'])
  })
  .prefix('/api/project-outline-budgets')
  .middleware([middleware.auth()])

// --- Phê duyệt cuối TM (BGH → TC-HC phát hành QĐ)
router
  .group(() => {
    router.get('/', [ProjectOutlineApprovalsController, 'index'])
    router.get('/:id', [ProjectOutlineApprovalsController, 'show'])
    router.post('/:id/bgh-approve', [ProjectOutlineApprovalsController, 'bghApprove'])
    router.post('/:id/bgh-reject', [ProjectOutlineApprovalsController, 'bghReject'])
    router.post('/:id/hc-publish', [ProjectOutlineApprovalsController, 'hcPublish'])
  })
  .prefix('/api/project-outline-approvals')
  .middleware([middleware.auth()])

// --- Hợp đồng BM.06 (US-05-01 bước 1: sinh dự thảo)
router
  .group(() => {
    router.get('/', [ProjectContractsController, 'index'])
    router.get('/by-outline/:outlineId', [ProjectContractsController, 'showByOutline'])
    router.post('/by-outline/:outlineId/generate', [ProjectContractsController, 'generate'])
    router.get('/:id/download', [ProjectContractsController, 'download'])
    router.get('/:id/flow', [ProjectContractsController, 'flow'])
    router.put('/:id/draft-form', [ProjectContractsController, 'saveDraftForm'])
    router.put('/:id/budget-lines', [ProjectModule56Controller, 'budgetSave'])
    router.post('/:id/submit-cnnv', [ProjectContractsController, 'submitCnnv'])
    router.post('/:id/cnnv-confirm', [ProjectContractsController, 'cnnvConfirm'])
    router.post('/:id/cnnv-return', [ProjectContractsController, 'cnnvReturn'])
    router.post('/:id/submit-bgh', [ProjectContractsController, 'submitBgh'])
    router.post('/:id/bgh-sign', [ProjectContractsController, 'bghSign'])
    router.post('/:id/bgh-return', [ProjectContractsController, 'bghReturn'])
    router.post('/:id/publish', [ProjectContractsController, 'publish'])
    router.put('/:id/sign-mode', [ProjectContractsController, 'signMode'])
    router.post('/:id/cnnv-sign', [ProjectContractsController, 'cnnvSign'])
    router.get('/:id', [ProjectContractsController, 'show'])
  })
  .prefix('/api/project-contracts')
  .middleware([middleware.auth()])

router
  .group(() => {
    router.get('/my-owned-tasks', [ProjectModule56Controller, 'myOwnedTasks'])
    router.get('/budget/:outlineId', [ProjectModule56Controller, 'budgetShow'])
    router.get('/payments', [ProjectModule56Controller, 'payments'])
    router.post('/payments', [ProjectModule56Controller, 'paymentSave'])
    router.get('/payments/:id', [ProjectModule56Controller, 'paymentShow'])
    router.delete('/payments/:id', [ProjectModule56Controller, 'paymentDelete'])
    router.post('/payments/:id/pkh', [ProjectModule56Controller, 'paymentPkh'])
    router.post('/payments/:id/tc', [ProjectModule56Controller, 'paymentTc'])
    router.get('/procurements', [ProjectModule56Controller, 'procurements'])
    router.get('/procurements/:id', [ProjectModule56Controller, 'procurementShow'])
    router.post('/procurements', [ProjectModule56Controller, 'procurementSave'])
    router.post('/procurements/:id/pkh', [ProjectModule56Controller, 'procurementPkh'])
    router.post('/procurements/:id/csvc', [ProjectModule56Controller, 'procurementCsvc'])
    router.post('/procurements/:id/receive', [ProjectModule56Controller, 'procurementReceive'])
    router.post('/procurements/:id/tc', [ProjectModule56Controller, 'procurementTc'])
    router.get('/progress', [ProjectModule56Controller, 'progress'])
    router.post('/progress/periods/:periodId', [ProjectModule56Controller, 'progressSave'])
    router.delete('/progress/:id', [ProjectModule56Controller, 'progressDelete'])
    router.post('/progress/:id/pkh', [ProjectModule56Controller, 'progressPkh'])
    router.get('/adjustments', [ProjectModule56Controller, 'adjustments'])
    router.get('/adjustments/context', [ProjectModule56Controller, 'adjustmentContext'])
    router.get('/adjustments/principals', [ProjectModule56Controller, 'adjustmentPrincipals'])
    router.get('/adjustments/:id', [ProjectModule56Controller, 'adjustmentShow'])
    router.post('/adjustments', [ProjectModule56Controller, 'adjustmentSave'])
    router.post('/adjustments/:id/pkh', [ProjectModule56Controller, 'adjustmentPkh'])
    router.post('/adjustments/:id/lead-confirm', [ProjectModule56Controller, 'adjustmentLead'])
    router.post('/adjustments/:id/bgh', [ProjectModule56Controller, 'adjustmentBgh'])
    router.get('/achievements', [ProjectModule56Controller, 'achievements'])
    router.get('/final/my-eval-sheets', [ProjectModule56Controller, 'finalMyEvalSheets'])
    router.get('/final/eval-sheet-tracking', [ProjectModule56Controller, 'finalEvalSheetTracking'])
    router.get('/final/settlement-inbox', [ProjectModule56Controller, 'finalSettlementInbox'])
    router.get('/final/:outlineId', [ProjectModule56Controller, 'finalShow'])
    router.post('/final/:outlineId/notify', [ProjectModule56Controller, 'finalNotify'])
    router.put('/final/:outlineId/dossier', [ProjectModule56Controller, 'finalDossier'])
    router.get('/final/:outlineId/evaluation-request-docx', [
      ProjectModule56Controller,
      'finalEvaluationRequestDocx',
    ])
    router.get('/final/:outlineId/bao-cao-tong-ket-docx', [
      ProjectModule56Controller,
      'finalBaoCaoTongKetDocx',
    ])
    router.get('/final/:outlineId/ban-giai-trinh-docx', [
      ProjectModule56Controller,
      'finalBanGiaiTrinhDocx',
    ])
    router.put('/final/:outlineId/evaluation-request', [
      ProjectModule56Controller,
      'finalEvaluationRequest',
    ])
    router.post('/final/:outlineId/dossier-review', [ProjectModule56Controller, 'finalPkhDossier'])
    router.put('/final/:outlineId/council', [ProjectModule56Controller, 'finalCouncil'])
    router.post('/final/:outlineId/remind/:userId', [ProjectModule56Controller, 'finalRemind'])
    router.put('/final/:outlineId/sheet', [ProjectModule56Controller, 'finalSheet'])
    router.post('/final/:outlineId/minutes', [ProjectModule56Controller, 'finalMinutes'])
    router.post('/final/:outlineId/minutes-reopen', [ProjectModule56Controller, 'finalMinutesReopen'])
    router.post('/final/:outlineId/fail-decision', [ProjectModule56Controller, 'finalFail'])
    router.put('/final/:outlineId/explanation', [ProjectModule56Controller, 'finalExplanation'])
    router.post('/final/:outlineId/explanation-confirm', [ProjectModule56Controller, 'finalExplanationConfirm'])
    router.post('/final/:outlineId/explanation-extend', [ProjectModule56Controller, 'finalExtend'])
    router.put('/final/:outlineId/settlement', [ProjectModule56Controller, 'finalSettlement'])
    router.post('/final/:outlineId/settlement-pkh', [ProjectModule56Controller, 'finalSettlementPkh'])
    router.post('/final/:outlineId/variance', [ProjectModule56Controller, 'finalVariance'])
    router.post('/final/:outlineId/settlement-tc', [ProjectModule56Controller, 'finalSettlementTc'])
    router.put('/final/:outlineId/liquidation', [ProjectModule56Controller, 'finalLiquidationSave'])
    router.post('/final/:outlineId/liquidation-submit', [ProjectModule56Controller, 'finalLiquidationSubmit'])
    router.post('/final/:outlineId/liquidation-bgh', [ProjectModule56Controller, 'finalLiquidationBgh'])
    router.post('/final/:outlineId/liquidation-publish', [ProjectModule56Controller, 'finalLiquidationPublish'])
    router.post('/final/:outlineId/liquidation-cnnv', [ProjectModule56Controller, 'finalLiquidationCnnv'])
  })
  .prefix('/api/module56')
  .middleware([middleware.auth()])

// --- Dashboard / Home (theo role)
router
  .group(() => {
    router.get('/summary', [HomeController, 'summary'])
    router.get('/tasks', [HomeController, 'tasks'])
    router.get('/notifications', [HomeController, 'notifications'])
    router.get('/my-projects', [HomeController, 'myProjects']).middleware([middleware.personalWorkspace()])
    router.get('/my-ideas', [HomeController, 'myIdeas']).middleware([middleware.personalWorkspace()])
    router.get('/workflow-steps', [HomeController, 'workflowSteps'])
    router.get('/pending-proposals', [HomeController, 'pendingProposals'])
    router.get('/delayed-projects', [HomeController, 'delayedProjects'])
    router.get('/overview', [HomeController, 'overview'])
  })
  .prefix('/api/home')
  .middleware([middleware.auth()])

// --- Dashboard điều hành: số liệu, xuất báo cáo, lịch gửi email
router
  .group(() => {
    router.get('/', [ExecutiveDashboardController, 'show'])
    router.get('/export-excel', [ExecutiveDashboardController, 'excel'])
    router.get('/export-pdf', [ExecutiveDashboardController, 'pdf'])
    // Gửi số liệu ra ngoài qua email nên đòi thêm quyền xuất báo cáo
    router
      .group(() => {
        router.get('/schedule', [ExecutiveDashboardController, 'schedule'])
        router.put('/schedule', [ExecutiveDashboardController, 'updateSchedule'])
      })
      .use(middleware.permission('report.export'))
  })
  .prefix('/api/home/executive')
  .middleware([middleware.auth(), middleware.permission('dashboard.view_all')])

// --- KPI Engine (giờ NCKH theo QĐ 1883)
router
  .group(() => {
    router.get('/teachers/:profileId', [KpisController, 'teachersShow']).use(ViewScopeService.chan('xemDuocHoSo', 'profileId'))
    router.get('/publications/:id/breakdown', [KpisController, 'publicationsBreakdown'])
    router.get('/nckh-hours-report', [KpisController, 'nckhHoursReport'])
    router.get('/nckh-hours-report/export-excel', [KpisController, 'exportNckhHoursReportExcel'])
    router.get('/nckh-data-report/column-config', [KpisController, 'nckhDataReportColumnConfig'])
    router.put('/nckh-data-report/column-config', [KpisController, 'updateNckhDataReportColumnConfig'])
    router.get('/nckh-data-report/export-excel', [KpisController, 'exportNckhDataReportExcel'])
    router.post('/nckh-data-report/export-excel', [KpisController, 'exportNckhDataReportExcel'])
    router.get('/nckh-data-report', [KpisController, 'nckhDataReport'])
    router.post('/recalculate', [KpisController, 'recalculate'])
  })
  .prefix('/api/kpis')
  .middleware([middleware.auth()])

// Health check
router.get('/', async () => {
  return { hello: 'world' }
})
