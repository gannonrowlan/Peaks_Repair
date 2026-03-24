const locationsService = require("../services/locations.service");
const { listLocationOptions } = require("../services/org-access.service");
const { clientIp, currentUserId, isAppError, orgId } = require("./helpers");

function locationFormModel(overrides = {}) {
  return {
    error: null,
    form: {
      name: "",
      code: "",
      parent_location_id: "",
      notes: "",
      ...overrides,
    },
  };
}

async function renderLocationForm(req, res, options = {}) {
  const organizationId = orgId(req);
  const locations = await listLocationOptions(organizationId);

  return res.render("locations/form", {
    locations: locations.filter(
      (location) => Number(location.id) !== Number(options.locationId || 0)
    ),
    ...locationFormModel(options.form),
    error: options.error || null,
    isEdit: Boolean(options.locationId),
    locationId: options.locationId || null,
  });
}

exports.list = async (req, res) => {
  const organizationId = orgId(req);
  const locations = await locationsService.listLocations(organizationId, req.query);

  return res.render("locations/list", {
    locations,
    filters: {
      q: req.query.q || "",
    },
  });
};

exports.detail = async (req, res) => {
  const organizationId = orgId(req);
  const detail = await locationsService.getLocationDetail(organizationId, Number(req.params.id));

  return res.render("locations/detail", detail);
};

exports.getNew = async (req, res) => {
  return renderLocationForm(req, res);
};

exports.postNew = async (req, res) => {
  try {
    const locationId = await locationsService.createLocation({
      organizationId: orgId(req),
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/locations/${locationId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;

    return renderLocationForm(req, res, {
      error: error.message,
      form: req.body,
    });
  }
};

exports.getEdit = async (req, res) => {
  const organizationId = orgId(req);
  const detail = await locationsService.getLocationDetail(organizationId, Number(req.params.id));

  return renderLocationForm(req, res, {
    locationId: detail.location.id,
    form: {
      name: detail.location.name,
      code: detail.location.code || "",
      parent_location_id: detail.location.parent_location_id || "",
      notes: detail.location.notes || "",
    },
  });
};

exports.postEdit = async (req, res) => {
  const locationId = Number(req.params.id);

  try {
    await locationsService.updateLocation({
      organizationId: orgId(req),
      locationId,
      userId: currentUserId(req),
      body: req.body,
      ipAddress: clientIp(req),
    });

    return res.redirect(`/locations/${locationId}`);
  } catch (error) {
    if (!isAppError(error)) throw error;

    return renderLocationForm(req, res, {
      locationId,
      error: error.message,
      form: req.body,
    });
  }
};
