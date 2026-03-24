const { ASSET_CONDITIONS, ASSET_STATUSES } = require("../services/constants");
const assetsService = require("../services/assets.service");
const {
  listAssetOptions,
  listLocationOptions,
} = require("../services/org-access.service");
const { buildAbsoluteUrl } = require("../utils/request-url");
const { clientIp, currentUserId, isAppError, orgId } = require("./helpers");

function assetFormModel(overrides = {}) {
  return {
    error: null,
    form: {
      asset_tag: "",
      equipment_name: "",
      serial_number: "",
      manufacturer: "",
      model: "",
      department: "",
      status: "IN_SERVICE",
      condition: "GOOD",
      purchase_date: "",
      purchase_price: "",
      current_location_id: "",
      parent_asset_id: "",
      notes: "",
      qr_code_value: "",
      ...overrides,
    },
  };
}

async function loadAssetFormOptions(organizationId, assetId = null) {
  const [locations, assets] = await Promise.all([
    listLocationOptions(organizationId),
    listAssetOptions(organizationId),
  ]);

  return {
    locations,
    parentAssetOptions: assets.filter((asset) => Number(asset.id) !== Number(assetId)),
    assetStatusOptions: ASSET_STATUSES,
    assetConditionOptions: ASSET_CONDITIONS,
  };
}

async function renderAssetForm(req, res, options = {}) {
  const organizationId = orgId(req);
  const viewData = await loadAssetFormOptions(organizationId, options.assetId || null);

  return res.render(options.view, {
    ...viewData,
    ...assetFormModel(options.form),
    error: options.error || null,
    isEdit: Boolean(options.assetId),
    assetId: options.assetId || null,
  });
}

exports.list = async (req, res) => {
  const organizationId = orgId(req);
  const [assets, locations] = await Promise.all([
    assetsService.listAssets(organizationId, req.query),
    listLocationOptions(organizationId),
  ]);

  return res.render("assets/list", {
    assets,
    locations,
    filters: {
      q: req.query.q || "",
      status: req.query.status || "",
      location: req.query.location || "",
      sort: req.query.sort || "updated",
      dir: req.query.dir || "desc",
    },
    assetStatusOptions: ASSET_STATUSES,
  });
};

exports.detail = async (req, res) => {
  const organizationId = orgId(req);
  const detail = await assetsService.getAssetDetail(organizationId, Number(req.params.id));
  const scanPath = `/scan/assets/${encodeURIComponent(detail.asset.qr_code_value)}`;

  return res.render("assets/detail", {
    ...detail,
    scanPath,
    qrTargetUrl: buildAbsoluteUrl(req, scanPath),
  });
};

exports.printLabel = async (req, res) => {
  const organizationId = orgId(req);
  const detail = await assetsService.getAssetDetail(organizationId, Number(req.params.id));
  const scanPath = `/scan/assets/${encodeURIComponent(detail.asset.qr_code_value)}`;

  return res.render("assets/label", {
    asset: detail.asset,
    scanPath,
    qrTargetUrl: buildAbsoluteUrl(req, scanPath),
  });
};

exports.getNew = async (req, res) => {
  return renderAssetForm(req, res, {
    view: "assets/form",
  });
};

exports.postNew = async (req, res) => {
  try {
    const assetId = await assetsService.createAsset({
      organizationId: orgId(req),
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/assets/${assetId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;

    return renderAssetForm(req, res, {
      view: "assets/form",
      error: error.message,
      form: req.body,
    });
  }
};

exports.getEdit = async (req, res) => {
  const organizationId = orgId(req);
  const { asset } = await assetsService.getAssetDetail(organizationId, Number(req.params.id));

  return renderAssetForm(req, res, {
    view: "assets/form",
    assetId: asset.id,
    form: {
      asset_tag: asset.asset_tag,
      equipment_name: asset.equipment_name,
      serial_number: asset.serial_number || "",
      manufacturer: asset.manufacturer || "",
      model: asset.model || "",
      department: asset.department || "",
      status: asset.status,
      condition: asset.condition,
      purchase_date: asset.purchase_date ? String(asset.purchase_date).slice(0, 10) : "",
      purchase_price:
        asset.purchase_price === null || asset.purchase_price === undefined
          ? ""
          : String(asset.purchase_price),
      current_location_id: asset.current_location_id || "",
      parent_asset_id: asset.parent_asset_id || "",
      notes: asset.notes || "",
      qr_code_value: asset.qr_code_value || "",
    },
  });
};

exports.postEdit = async (req, res) => {
  const assetId = Number(req.params.id);

  try {
    await assetsService.updateAsset({
      organizationId: orgId(req),
      assetId,
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/assets/${assetId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;

    return renderAssetForm(req, res, {
      view: "assets/form",
      assetId,
      error: error.message,
      form: req.body,
    });
  }
};

exports.scanRedirect = async (req, res) => {
  const organizationId = orgId(req);
  const asset = await assetsService.getAssetByQrCode(
    organizationId,
    String(req.params.qrCode || "")
  );

  if (!asset) {
    return res.status(404).send("Asset not found");
  }

  return res.redirect(`/assets/${asset.id}`);
};
