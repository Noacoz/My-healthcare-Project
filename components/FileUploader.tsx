"use client";

import Image from "next/image";
import React, { useCallback } from "react";
import { useDropzone } from "react-dropzone";

import { convertFileToUrl } from "@/lib/utils";

type FileUploaderProps = {
  files: File[] | undefined;
  onChange: (files: File[]) => void;
};

const MAX_FILE_SIZE = 10 * 1024 * 1024;

export const FileUploader = ({ files, onChange }: FileUploaderProps) => {
  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      onChange(acceptedFiles.slice(0, 1));
    },
    [onChange]
  );

  const {
    getRootProps,
    getInputProps,
    fileRejections,
  } = useDropzone({
    onDrop,
    multiple: false,
    maxFiles: 1,
    maxSize: MAX_FILE_SIZE,
    accept: {
      "application/pdf": [".pdf"],
      "image/jpeg": [".jpg", ".jpeg"],
      "image/png": [".png"],
    },
  });

  const selectedFile = files?.[0];
  const isPdf = selectedFile?.type === "application/pdf";
  const rejectionMessage = fileRejections[0]?.errors[0]?.message;

  return (
    <div>
      <div {...getRootProps()} className="file-upload">
        <input {...getInputProps()} />

        {selectedFile ? (
          isPdf ? (
            <div className="flex flex-col items-center gap-3 p-6">
              <Image
                src="/assets/icons/upload.svg"
                width={40}
                height={40}
                alt="PDF document"
              />
              <p className="text-14-regular break-all">
                {selectedFile.name}
              </p>
              <p className="text-12-regular">PDF document selected</p>
            </div>
          ) : (
            <Image
              src={convertFileToUrl(selectedFile)}
              width={1000}
              height={1000}
              alt="Selected identification document"
              className="max-h-[400px] overflow-hidden object-cover"
            />
          )
        ) : (
          <>
            <Image
              src="/assets/icons/upload.svg"
              width={40}
              height={40}
              alt="upload"
            />
            <div className="file-upload_label">
              <p className="text-14-regular">
                <span className="text-green-500">Click to upload </span>
                or drag and drop
              </p>
              <p className="text-12-regular">
                PDF, JPG, JPEG or PNG (maximum 10 MB)
              </p>
            </div>
          </>
        )}
      </div>

      {rejectionMessage && (
        <p className="text-12-regular mt-2 text-red-500">
          {rejectionMessage}
        </p>
      )}
    </div>
  );
};
