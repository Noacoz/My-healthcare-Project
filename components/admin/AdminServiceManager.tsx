"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";

import {
  createDepartment,
  createService,
  setDepartmentActive,
  setServiceActive,
} from "@/lib/actions/catalog.actions";

type Department = {
  $id: string;
  name: string;
  slug: string;
  description?: string;
  isActive: boolean;
};

type Service = {
  $id: string;
  departmentId: string;
  name: string;
  description?: string;
  durationMinutes: number;
  isActive: boolean;
};

export function AdminServiceManager({
  departments,
  services,
  canManage = true,
}: {
  departments: Department[];
  services: Service[];
  canManage?: boolean;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [departmentName, setDepartmentName] = useState("");
  const [departmentSlug, setDepartmentSlug] = useState("");
  const [departmentDescription, setDepartmentDescription] = useState("");
  const [serviceName, setServiceName] = useState("");
  const [serviceDepartmentId, setServiceDepartmentId] = useState(
    departments.find((item) => item.isActive)?.$id || ""
  );
  const [serviceDescription, setServiceDescription] = useState("");
  const [serviceDuration, setServiceDuration] = useState("30");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const submitDepartment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");

    try {
      const result = await createDepartment({
        name: departmentName,
        slug: departmentSlug,
        description: departmentDescription,
      });

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Department not created", message: result.error });
        return;
      }

      setDepartmentName("");
      setDepartmentSlug("");
      setDepartmentDescription("");
      setMessage("Department created.");
      notify({ variant: "success", title: "Department created", message: "The new department is available in the clinic catalogue." });
      router.refresh();
    } catch {
      setError("Department could not be created.");
      notify({ variant: "error", title: "Department not created", message: "Please review the details and try again." });
    } finally {
      setPending(false);
    }
  };

  const submitService = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");

    try {
      const result = await createService({
        departmentId: serviceDepartmentId,
        name: serviceName,
        description: serviceDescription,
        durationMinutes: Number(serviceDuration),
      });

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Service not created", message: result.error });
        return;
      }

      setServiceName("");
      setServiceDescription("");
      setMessage("Service created.");
      notify({ variant: "success", title: "Service created", message: "The new service is available in the clinic catalogue." });
      router.refresh();
    } catch {
      setError("Service could not be created.");
      notify({ variant: "error", title: "Service not created", message: "Please review the details and try again." });
    } finally {
      setPending(false);
    }
  };

  const toggleDepartment = async (department: Department) => {
    setPending(true);
    setError("");

    try {
      const result = await setDepartmentActive(
        department.$id,
        !department.isActive
      );

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Department status not changed", message: result.error });
        return;
      }

      notify({ variant: "success", title: department.isActive ? "Department deactivated" : "Department activated", message: "The clinic department status has been updated." });
      router.refresh();
    } catch {
      setError("Department status could not be changed.");
      notify({ variant: "error", title: "Department status not changed", message: "Refresh the catalogue and try again." });
    } finally {
      setPending(false);
    }
  };

  const toggleService = async (service: Service) => {
    setPending(true);
    setError("");

    try {
      const result = await setServiceActive(service.$id, !service.isActive);

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Service status not changed", message: result.error });
        return;
      }

      notify({ variant: "success", title: service.isActive ? "Service deactivated" : "Service activated", message: "The clinic service status has been updated." });
      router.refresh();
    } catch {
      setError("Service status could not be changed.");
      notify({ variant: "error", title: "Service status not changed", message: "Refresh the catalogue and try again." });
    } finally {
      setPending(false);
    }
  };

  const activeDepartments = departments.filter((item) => item.isActive);

  return (
    <div className="space-y-8">
      {canManage ? <div className="grid gap-6 xl:grid-cols-2">
        <form onSubmit={submitDepartment} className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
          <div>
            <h2 className="text-lg font-semibold">Add department</h2>
            <p className="mt-1 text-sm text-dark-700">Create a clinic department for service grouping.</p>
          </div>
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Department name</span>
            <input
              required
              minLength={2}
              maxLength={100}
              value={departmentName}
              onChange={(event) => {
                setDepartmentName(event.target.value);
                setDepartmentSlug(
                  event.target.value
                    .toLowerCase()
                    .trim()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-|-$/g, "")
                );
              }}
              className="shad-input w-full rounded-lg border p-3"
              placeholder="Outpatient"
            />
          </label>
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Slug</span>
            <input
              required
              minLength={2}
              maxLength={100}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              value={departmentSlug}
              onChange={(event) => setDepartmentSlug(event.target.value)}
              className="shad-input w-full rounded-lg border p-3"
              placeholder="outpatient"
            />
          </label>
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Description</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={departmentDescription}
              onChange={(event) => setDepartmentDescription(event.target.value)}
              className="shad-textArea w-full rounded-lg border p-3"
            />
          </label>
          <button disabled={pending} className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {pending ? "Saving..." : "Create department"}
          </button>
        </form>

        <form onSubmit={submitService} className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
          <div>
            <h2 className="text-lg font-semibold">Add service</h2>
            <p className="mt-1 text-sm text-dark-700">Define a bookable service and its standard duration.</p>
          </div>
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Department</span>
            <select
              required
              value={serviceDepartmentId}
              onChange={(event) => setServiceDepartmentId(event.target.value)}
              className="shad-input w-full rounded-lg border p-3"
            >
              <option value="">Choose department</option>
              {activeDepartments.map((department) => (
                <option key={department.$id} value={department.$id}>
                  {department.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Service name</span>
            <input
              required
              minLength={2}
              maxLength={150}
              value={serviceName}
              onChange={(event) => setServiceName(event.target.value)}
              className="shad-input w-full rounded-lg border p-3"
              placeholder="General consultation"
            />
          </label>
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Standard duration (minutes)</span>
            <input
              type="number"
              required
              min={5}
              max={480}
              step={5}
              value={serviceDuration}
              onChange={(event) => setServiceDuration(event.target.value)}
              className="shad-input w-full rounded-lg border p-3"
            />
          </label>
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Description</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={serviceDescription}
              onChange={(event) => setServiceDescription(event.target.value)}
              className="shad-textArea w-full rounded-lg border p-3"
            />
          </label>
          <button
            type="submit"
            disabled={pending || activeDepartments.length === 0}
            className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {pending ? "Saving..." : "Create service"}
          </button>
          {activeDepartments.length === 0 && (
            <p className="text-xs text-amber-300">Create an active department before adding services.</p>
          )}
        </form>
      </div> : <p className="rounded-xl border border-dark-400 bg-dark-300 p-4 text-sm text-dark-700">Read-only catalogue access. Department and service changes require the departments:manage permission.</p>}

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="overflow-hidden rounded-2xl border border-dark-400 bg-dark-200">
          <div className="border-b border-dark-400 px-5 py-4">
            <h2 className="font-semibold">Departments</h2>
            <p className="mt-1 text-xs text-dark-600">{departments.length} records</p>
          </div>
          {departments.length === 0 ? (
            <p className="p-5 text-sm text-dark-700">No departments created yet.</p>
          ) : (
            <div className="divide-y divide-dark-400">
              {departments.map((department) => (
                <article key={department.$id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="font-medium">{department.name}</p>
                    <p className="mt-1 text-xs text-dark-600">{department.slug}</p>
                  </div>
                  {canManage && <button
                    type="button"
                    disabled={pending}
                    onClick={() => toggleDepartment(department)}
                    className="shrink-0 rounded-lg border border-dark-500 px-3 py-2 text-xs font-semibold text-dark-700 hover:border-green-500 hover:text-white disabled:opacity-50"
                  >
                    {department.isActive ? "Deactivate" : "Activate"}
                  </button>}
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl border border-dark-400 bg-dark-200">
          <div className="border-b border-dark-400 px-5 py-4">
            <h2 className="font-semibold">Services</h2>
            <p className="mt-1 text-xs text-dark-600">{services.length} records</p>
          </div>
          {services.length === 0 ? (
            <p className="p-5 text-sm text-dark-700">No services created yet.</p>
          ) : (
            <div className="divide-y divide-dark-400">
              {services.map((service) => (
                <article key={service.$id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="font-medium">{service.name}</p>
                    <p className="mt-1 text-xs text-dark-600">
                      {departments.find((department) => department.$id === service.departmentId)?.name || "Department unavailable"}
                      {" · "}{service.durationMinutes} min
                    </p>
                  </div>
                  {canManage && <button
                    type="button"
                    disabled={pending}
                    onClick={() => toggleService(service)}
                    className="shrink-0 rounded-lg border border-dark-500 px-3 py-2 text-xs font-semibold text-dark-700 hover:border-green-500 hover:text-white disabled:opacity-50"
                  >
                    {service.isActive ? "Deactivate" : "Activate"}
                  </button>}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {message && <p role="status" className="text-sm text-green-400">{message}</p>}
    </div>
  );
}
